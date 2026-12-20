/**
 * Due time-to-leave sends, from the prepared copies (lib/time-to-leave-prepared.ts).
 *
 * Kept small on purpose (Workers Free: 10 ms CPU): no itinerary, time zone,
 * account or template modules. Two Upstash pipelines, then one Resend fetch
 * per email. Same rules as before: one record per traveler per flight, an
 * atomic claim, the record key as the Resend Idempotency-Key, a 409 on an
 * idempotent request counted as sent, opt-outs honored, List-Unsubscribe and
 * List-Unsubscribe-Post headers.
 */

import { leaveLinkOrigin, LEAVE_UNSUBSCRIBE_PATH } from "@/lib/time-to-leave-unsubscribe";
import { ORIGIN_PLACEHOLDER, PREPARED_PREFIX, type PreparedFlight } from "@/lib/time-to-leave-prepared";

const LEAVE_INDEX_KEY = "white-glove:time-to-leave:index";
const LEAD_MS = 3 * 3600_000;
const SENT_TTL_SECONDS = 60 * 24 * 3600;
const CLAIM_MS = 5 * 60_000;
const MAX_SENDS_PER_RUN = 10;
const RESEND_API_URL = "https://api.resend.com/emails";
const SENDER = "White Glove Itineraries <no-reply@whitegloveitineraries.com>";

const CLAIM_SCRIPT =
  "local v = redis.call('GET', KEYS[1]) " +
  "if v == 'sent' then return 0 end " +
  "if v then local ts = tonumber(string.match(v, '^sending:(%d+)')) if ts and tonumber(ARGV[1]) - ts < tonumber(ARGV[2]) then return 0 end end " +
  "redis.call('SET', KEYS[1], 'sending:' .. ARGV[1], 'PX', ARGV[2]) return 1";

export type LeaveRunResult = { due: number; sent: number; skipped: number; failed: number; deferred: number; prepared?: boolean };

function cfg(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function pipeline(commands: (string | number)[][]): Promise<unknown[] | null> {
  const c = cfg();
  if (!c || !commands.length) return null;
  try {
    const res = await fetch(c.url + "/pipeline", {
      method: "POST",
      headers: { Authorization: "Bearer " + c.token, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as { result?: unknown; error?: unknown }[];
    return rows.map((r) => (r && "error" in r && r.error ? null : r?.result));
  } catch {
    return null;
  }
}

function unsubscribed(raw: unknown): boolean {
  if (typeof raw !== "string" || !raw) return false;
  try {
    return Boolean((JSON.parse(raw) as { unsubscribedAt?: string }).unsubscribedAt);
  } catch {
    return false;
  }
}

/**
 * Send due prepared emails. Returns null when a due flight has no prepared
 * copy, so the caller can fall back to building the emails itself.
 */
export async function sendPreparedLeaveEmails(nowMs: number, requestUrl?: string | null): Promise<LeaveRunResult | null> {
  const due = await pipeline([["ZRANGEBYSCORE", LEAVE_INDEX_KEY, "(" + nowMs, nowMs + LEAD_MS, "LIMIT", 0, 20]]);
  const members = Array.isArray(due?.[0]) ? (due![0] as string[]) : null;
  if (!members) return null;
  if (!members.length) return { due: 0, sent: 0, skipped: 0, failed: 0, deferred: 0, prepared: true };
  const raws = await pipeline(members.map((m) => ["GET", PREPARED_PREFIX + m]));
  if (!raws) return null;
  const flights: PreparedFlight[] = [];
  for (const raw of raws) {
    if (typeof raw !== "string") return null;
    try {
      const parsed = JSON.parse(raw) as PreparedFlight;
      if (parsed?.v !== 1 || !Array.isArray(parsed.recipients)) return null;
      flights.push(parsed);
    } catch {
      return null;
    }
  }
  const origin = leaveLinkOrigin(requestUrl);
  const jobs = flights.flatMap((f) => f.recipients).filter((r) => nowMs < (flights.find((f) => f.recipients.includes(r))?.departureMs ?? Infinity));
  const result: LeaveRunResult = { due: jobs.length, sent: 0, skipped: 0, failed: 0, deferred: 0, prepared: true };
  if (!jobs.length) return result;

  // One pipeline: opt-out state and claim for every recipient.
  const cmds: (string | number)[][] = [];
  for (const r of jobs) {
    const email = r.email.trim().toLowerCase();
    cmds.push(["GET", "white-glove:time-to-leave:off:" + email]);
    cmds.push(["GET", "white-glove:alert:" + email]);
    cmds.push(["EVAL", CLAIM_SCRIPT, 1, r.recordKey, nowMs, CLAIM_MS]);
  }
  const state = await pipeline(cmds);
  if (!state) return null;

  const after: (string | number)[][] = [];
  for (let i = 0; i < jobs.length; i++) {
    const r = jobs[i];
    const off = state[i * 3];
    const alert = state[i * 3 + 1];
    const claimed = Number(state[i * 3 + 2]) === 1;
    if (off || unsubscribed(alert)) {
      result.skipped += 1;
      if (claimed) after.push(["DEL", r.recordKey]);
      continue;
    }
    if (!claimed) {
      result.skipped += 1;
      continue;
    }
    if (result.sent + result.failed >= MAX_SENDS_PER_RUN) {
      result.deferred += 1;
      after.push(["DEL", r.recordKey]);
      continue;
    }
    const ok = await sendOne(r, origin);
    if (ok) {
      result.sent += 1;
      after.push(["SET", r.recordKey, "sent", "EX", SENT_TTL_SECONDS]);
    } else {
      result.failed += 1;
      after.push(["DEL", r.recordKey]);
    }
  }
  if (after.length) await pipeline(after);
  return result;
}

async function sendOne(r: PreparedFlight["recipients"][number], origin: string): Promise<boolean> {
  const apiKey = process.env.ITINERARIES_RESEND_API_KEY || process.env.RESEND_API_KEY;
  if (!apiKey) return false;
  const unsubscribeUrl = r.token ? origin + LEAVE_UNSUBSCRIBE_PATH + "?token=" + encodeURIComponent(r.token) + (r.lang !== "en" ? "&lang=" + r.lang : "") : null;
  const swap = (v: string) => v.split(ORIGIN_PLACEHOLDER).join(origin);
  try {
    const response = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json", "Idempotency-Key": r.recordKey.slice(0, 250) },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        from: SENDER,
        to: r.email,
        subject: r.subject,
        html: swap(r.html),
        text: swap(r.text),
        ...(unsubscribeUrl ? { headers: { "List-Unsubscribe": "<" + unsubscribeUrl + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
      }),
    });
    if (response.status === 409) return true;
    if (!response.ok) console.error("[email] send failed:", response.status, "time to leave");
    return response.ok;
  } catch {
    return false;
  }
}
