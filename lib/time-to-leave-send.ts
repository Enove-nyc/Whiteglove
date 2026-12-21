/**
 * Due time-to-leave sends, from the prepared copies (lib/time-to-leave-prepared.ts).
 *
 * Kept small on purpose (Workers Free: 10 ms CPU). This module imports
 * nothing: the prepared module pulls in the account store and most of the
 * app (about 800 KB of modules), which a cold isolate had to evaluate on a
 * due run.
 *
 * One Upstash round trip per cron run. The pipeline that checks what is due
 * also runs one Lua step that, for every due flight, reads the prepared copy,
 * checks opt-outs and claims each recipient's record. It returns the email
 * bodies only for recipients this run claimed, so a repeat run where
 * everything was already sent gets back only counts and parses no email.
 *
 * Same rules as before: one record per traveler per flight, an atomic claim,
 * the record key as the Resend Idempotency-Key, a 409 on an idempotent
 * request counted as sent, opt-outs honored, List-Unsubscribe and
 * List-Unsubscribe-Post headers.
 */

const LEAVE_INDEX_KEY = "white-glove:time-to-leave:index";
const BACKFILL_DONE_KEY = "white-glove:time-to-leave:backfill-done";
const BOOKING_QUEUE_KEY = "white-glove:booking-reminder-queue";
const TRAVELER_REMINDERS_KEY = "white-glove:traveler-reminders";
const PREPARED_PREFIX = "white-glove:time-to-leave:prepared:";
const ORIGIN_PLACEHOLDER = "{{ORIGIN}}";
const UNSUBSCRIBE_PATH = "/unsubscribe/time-to-leave";
const PRODUCTION_ORIGIN = "https://www.whitegloveitineraries.com";
const LEAD_MS = 3 * 3600_000;
const SENT_TTL_SECONDS = 60 * 24 * 3600;
const CLAIM_MS = 5 * 60_000;
const MAX_SENDS_PER_RUN = 10;
const RESEND_API_URL = "https://api.resend.com/emails";
const SENDER = "White Glove Itineraries <no-reply@whitegloveitineraries.com>";

/**
 * ARGV: now ms, lead ms, claim ms.
 * Returns JSON: { missing = true } when a due flight has no prepared copy,
 * otherwise counts plus the claimed recipients with their email bodies.
 */
export const DUE_SCRIPT = [
  "local now = tonumber(ARGV[1])",
  // While the one-time index backfill is unfinished, the cron runs the full
  // job (lib/time-to-leave.ts). That job claims each record itself, so this
  // script must not claim first: a fresh claim would make the full job skip
  // the recipient, and no email would be sent.
  "local backfill = not redis.call('GET', '" + BACKFILL_DONE_KEY + "')",
  "local members = redis.call('ZRANGEBYSCORE', KEYS[1], '(' .. ARGV[1], now + tonumber(ARGV[2]), 'LIMIT', 0, 20)",
  // Drop a due index entry when the owner account, the trip, or the flight is
  // gone, deleted, unpublished, or cancelled. Do not count it as due and do
  // not send it. This clears leftovers left by an earlier deletion.
  "local function drop_member(m)",
  "  redis.call('ZREM', KEYS[1], m)",
  "  redis.call('DEL', '" + PREPARED_PREFIX + "' .. m)",
  "  local ok, parts = pcall(cjson.decode, m)",
  "  if ok and type(parts) == 'table' and parts[1] then",
  "    redis.call('SREM', 'white-glove:time-to-leave:index-owner:' .. string.lower(tostring(parts[1])), m)",
  "  end",
  "end",
  "local function still_live(m)",
  "  local ok, parts = pcall(cjson.decode, m)",
  "  if not ok or type(parts) ~= 'table' then return false end",
  "  local owner = string.lower(tostring(parts[1] or ''))",
  "  local trip_id = tostring(parts[2] or '')",
  "  local flight_id = tostring(parts[3] or '')",
  "  if owner == '' or trip_id == '' or flight_id == '' then return false end",
  "  if redis.call('EXISTS', 'white-glove:account:' .. owner) == 0 then return false end",
  "  local raw = redis.call('GET', 'white-glove:account-data:' .. owner)",
  "  if not raw then return false end",
  "  local okd, data = pcall(cjson.decode, raw)",
  "  if not okd or type(data) ~= 'table' then return false end",
  "  local trip = nil",
  "  if type(data.trips) == 'table' then",
  "    for _, t in ipairs(data.trips) do",
  "      if type(t) == 'table' and tostring(t.id or '') == trip_id then trip = t break end",
  "    end",
  "  elseif trip_id == 'legacy' and type(data.itinerary) == 'table' then",
  "    trip = data",
  "  end",
  "  if not trip then return false end",
  "  local pub = trip.travelerPublication",
  "  if type(pub) ~= 'table' or type(pub.itinerary) ~= 'table' then return false end",
  "  local flights = pub.itinerary.flights",
  "  if type(flights) ~= 'table' then return false end",
  "  for _, f in ipairs(flights) do",
  "    if type(f) == 'table' and tostring(f.id or '') == flight_id and f.cancelled ~= true then return true end",
  "  end",
  "  return false",
  "end",
  "local live = {}",
  "local dropped = 0",
  "for _, m in ipairs(members) do",
  "  if still_live(m) then table.insert(live, m) else drop_member(m) dropped = dropped + 1 end",
  "end",
  "members = live",
  // Backfill may still be running. Prepared copies can still be claimed and sent here.
  "local claim = tonumber(ARGV[3])",
  "local out = { due = dropped, skipped = dropped, send = {} }",
  "if dropped > 0 then out.reasons = { 'dropped' } end",
  // Check every due flight has a prepared copy before claiming anyone. A
  // missing copy sends the run to the full job, which must not find claims
  // this script already wrote for an earlier flight in the same window.
  "for _, m in ipairs(members) do",
  "  local raw = redis.call('GET', '" + PREPARED_PREFIX + "' .. m)",
  "  if not raw then return '{\"missing\":true}' end",
  "  local ok, flight = pcall(cjson.decode, raw)",
  "  if not ok or type(flight) ~= 'table' or flight.v ~= 1 or type(flight.recipients) ~= 'table' then return '{\"missing\":true}' end",
  "end",
  "for _, m in ipairs(members) do",
  "  local raw = redis.call('GET', '" + PREPARED_PREFIX + "' .. m)",
  "  local ok, flight = pcall(cjson.decode, raw)",
  "  if now < (tonumber(flight.departureMs) or 0) then",
  "    for _, r in ipairs(flight.recipients) do",
  "      out.due = out.due + 1",
  "      local email = string.lower(r.email)",
  "      local opted = false",
  "      if redis.call('GET', 'white-glove:time-to-leave:off:' .. email) then opted = true end",
  "      local alert = redis.call('GET', 'white-glove:alert:' .. email)",
  "      if alert then local oka, a = pcall(cjson.decode, alert) if oka and type(a) == 'table' and a.unsubscribedAt then opted = true end end",
  "      local v = redis.call('GET', r.recordKey)",
  "      local claimed = false",
  "      if v == 'sent' then claimed = false",
  "      elseif v then",
  "        local ts = tonumber(string.match(v, '^sending:(%d+)'))",
  "        if not (ts and now - ts < claim) then redis.call('SET', r.recordKey, 'sending:' .. ARGV[1], 'PX', claim) claimed = true end",
  "      else redis.call('SET', r.recordKey, 'sending:' .. ARGV[1], 'PX', claim) claimed = true end",
  "      if opted then",
  "        out.skipped = out.skipped + 1",
  "        if claimed then redis.call('DEL', r.recordKey) end",
  "      elseif not claimed then out.skipped = out.skipped + 1",
  "      else table.insert(out.send, r) end",
  "    end",
  "  end",
  "end",
  "if #out.send == 0 then out.send = nil end",
  "return cjson.encode(out)",
].join("\n");

export type PreparedRecipient = {
  email: string;
  recordKey: string;
  lang: "en" | "es" | "he";
  token: string | null;
  subject: string;
  html: string;
  text: string;
};

export type LeaveRunResult = { due: number; sent: number; skipped: number; failed: number; deferred: number; prepared?: boolean; reasons?: string[] };

export type CronCheck = {
  leave: boolean;
  backfill: boolean;
  booking: boolean;
  travelers: boolean;
  marker: boolean;
  cursor: string | null;
  pending: number;
  /** Parsed Lua result, or null when the step failed. */
  dueResult: { missing?: boolean; backfill?: boolean; due?: number; skipped?: number; send?: PreparedRecipient[]; reasons?: string[] } | null;
};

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

/** The one round trip: what is due, plus the due time-to-leave claims. */
export async function checkCron(nowMs: number): Promise<CronCheck | null> {
  const rows = await pipeline([
    ["ZCOUNT", LEAVE_INDEX_KEY, "(" + nowMs, nowMs + LEAD_MS],
    ["GET", BACKFILL_DONE_KEY],
    ["ZCOUNT", BOOKING_QUEUE_KEY, "-inf", nowMs],
    ["ZCOUNT", TRAVELER_REMINDERS_KEY, "-inf", nowMs],
    ["EVAL", DUE_SCRIPT, 1, LEAVE_INDEX_KEY, nowMs, LEAD_MS, CLAIM_MS],
    ["GET", "white-glove:time-to-leave:backfill-cursor"],
    ["GET", "white-glove:time-to-leave:backfill-pending"],
  ]);
  if (!rows || rows.length < 5) return null;
  let dueResult: CronCheck["dueResult"] = null;
  if (typeof rows[4] === "string") {
    try { dueResult = JSON.parse(rows[4]); } catch { dueResult = null; }
  }
  let pending = 0;
  if (typeof rows[6] === "string" && rows[6]) {
    try {
      const parsed = JSON.parse(rows[6]);
      pending = Array.isArray(parsed) ? parsed.length : 0;
    } catch { pending = 0; }
  }
  return {
    leave: Number(rows[0] ?? 0) > 0,
    backfill: !rows[1],
    booking: Number(rows[2] ?? 0) > 0,
    travelers: Number(rows[3] ?? 0) > 0,
    dueResult,
    marker: Boolean(rows[1]),
    cursor: rows[5] == null || rows[5] === "" ? null : String(rows[5]),
    pending,
  };
}

/** Preview links stay on the preview; production uses www. */
export function linkOrigin(requestUrl?: string | null): string {
  if (!requestUrl) return PRODUCTION_ORIGIN;
  try {
    const u = new URL(requestUrl);
    if (u.hostname.endsWith(".workers.dev") || u.hostname === "localhost" || u.hostname === "127.0.0.1") return u.origin;
  } catch { /* production */ }
  return PRODUCTION_ORIGIN;
}

/** Send the recipients claimed by checkCron. Null means fall back to the full job. */
export async function sendClaimedLeaveEmails(dueResult: CronCheck["dueResult"], requestUrl?: string | null): Promise<LeaveRunResult | null> {
  if (!dueResult || dueResult.missing || dueResult.backfill) return null;
  const send = Array.isArray(dueResult.send) ? dueResult.send : [];
  const result: LeaveRunResult = { due: Number(dueResult.due ?? 0), sent: 0, skipped: Number(dueResult.skipped ?? 0), failed: 0, deferred: 0, prepared: true };
  if (Array.isArray(dueResult.reasons) && dueResult.reasons.length) result.reasons = dueResult.reasons.map(String);
  if (!send.length) return result;
  const origin = linkOrigin(requestUrl);
  const after: (string | number)[][] = [];
  for (const r of send) {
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

async function sendOne(r: PreparedRecipient, origin: string): Promise<boolean> {
  const apiKey = process.env.ITINERARIES_RESEND_API_KEY || process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("[email] send failed: sending key is not set", "time to leave");
    return false;
  }
  const unsubscribeUrl = r.token ? origin + UNSUBSCRIBE_PATH + "?token=" + encodeURIComponent(r.token) + (r.lang !== "en" ? "&lang=" + r.lang : "") : null;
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
  } catch (error) {
    console.error("[email] send failed:", error instanceof Error ? error.message : "unknown", "time to leave");
    return false;
  }
}

/** Marker, cursor and pending count, without claiming anyone. */
export async function readBackfillState(): Promise<{ marker: boolean; cursor: string | null; pending: number }> {
  const rows = await pipeline([
    ["GET", BACKFILL_DONE_KEY],
    ["GET", "white-glove:time-to-leave:backfill-cursor"],
    ["GET", "white-glove:time-to-leave:backfill-pending"],
  ]);
  let pending = 0;
  if (typeof rows?.[2] === "string" && rows[2]) {
    try {
      const parsed = JSON.parse(rows[2]);
      pending = Array.isArray(parsed) ? parsed.length : 0;
    } catch { pending = 0; }
  }
  return {
    marker: Boolean(rows?.[0]),
    cursor: rows?.[1] == null || rows?.[1] === "" ? null : String(rows[1]),
    pending,
  };
}
