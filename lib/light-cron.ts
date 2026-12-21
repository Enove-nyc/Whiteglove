/**
 * The 30-minute flight-status cron, answered without starting Next (free
 * plan: 10 ms of CPU).
 *
 * The timer used to call /api/cron/flight-status through the Next server,
 * which costs 200-450 ms of CPU on a fresh isolate before any work is done.
 * Here the Worker itself asks the existing Upstash, in one pipeline, whether
 * anything is due:
 *   - time-to-leave: departure index entries leaving within the next 3 hours,
 *     and whether the one-time index backfill is still running;
 *   - booking email reminders and traveler departure reminders that are due.
 * When nothing is due and the backfill is done, it answers at once.
 * Only when something is due (or the backfill still has accounts to index)
 * are the existing jobs loaded and run, with the same logic as the route:
 * same idempotency keys, 409 counted as sent, unsubscribe and published-trip
 * rules.
 */

export const LIGHT_CRON_PATH = "/api/cron/flight-status";
const LEAVE_INDEX_KEY = "white-glove:time-to-leave:index";
const BACKFILL_DONE_KEY = "white-glove:time-to-leave:backfill-done";
const BOOKING_QUEUE_KEY = "white-glove:booking-reminder-queue";
const TRAVELER_REMINDERS_KEY = "white-glove:traveler-reminders";
const LEAD_MS = 3 * 3600_000;

type Due = { leave: boolean; backfill: boolean; booking: boolean; travelers: boolean };

function config(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

/** One Upstash round trip. Null when storage is not configured or fails. */
export async function whatIsDue(nowMs: number): Promise<Due | null> {
  const cfg = config();
  if (!cfg) return null;
  try {
    const response = await fetch(cfg.url + "/pipeline", {
      method: "POST",
      headers: { Authorization: "Bearer " + cfg.token, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["ZCOUNT", LEAVE_INDEX_KEY, "(" + nowMs, nowMs + LEAD_MS],
        ["GET", BACKFILL_DONE_KEY],
        ["ZCOUNT", BOOKING_QUEUE_KEY, "-inf", nowMs],
        ["ZCOUNT", TRAVELER_REMINDERS_KEY, "-inf", nowMs],
      ]),
    });
    if (!response.ok) return null;
    const rows = (await response.json()) as { result?: unknown }[];
    if (!Array.isArray(rows) || rows.length < 4) return null;
    return {
      leave: Number(rows[0]?.result ?? 0) > 0,
      backfill: !rows[1]?.result,
      booking: Number(rows[2]?.result ?? 0) > 0,
      travelers: Number(rows[3]?.result ?? 0) > 0,
    };
  } catch {
    return null;
  }
}

export type LightCronResult = {
  ok: true;
  checked: 0;
  alerted: 0;
  travelerReminders: number;
  bookingReminders: number | null;
  timeToLeave: unknown;
  light: true;
};

/** Runs the cron. Never throws. */
export async function runLightCron(now = new Date(), requestUrl?: string | null): Promise<LightCronResult> {
  const out: LightCronResult = { ok: true, checked: 0, alerted: 0, travelerReminders: 0, bookingReminders: 0, timeToLeave: { due: 0, sent: 0, skipped: 0, failed: 0, deferred: 0 }, light: true };
  // One Upstash round trip. It loads only this small module, which imports nothing.
  const cron = await import("@/lib/time-to-leave-send");
  const due = await cron.checkCron(now.getTime());
  // Storage unreadable: fall back to running the jobs, which handle that themselves.
  const all = due ?? { leave: true, backfill: true, booking: true, travelers: true, dueResult: null };
  // Advance the one-time index backfill in a small chunk here, without loading
  // the full job, so an idle run stays cheap while the marker is still missing.
  if (all.backfill) {
    const index = await import("@/lib/time-to-leave-index");
    const finished = await index.backfillLeaveIndexStep(now.getTime()).catch(() => false);
    if (finished) all.backfill = false;
  }
  const jobs: Promise<void>[] = [];
  if (all.leave && !all.backfill && due) {
    // Due flights: the same round trip already claimed them from the prepared copies.
    // Only when a due flight has no prepared copy does the full job run.
    jobs.push((async () => {
      const prepared = await cron.sendClaimedLeaveEmails(due.dueResult, requestUrl).catch(() => null);
      if (prepared) { out.timeToLeave = prepared; return; }
      const full = await import("@/lib/time-to-leave");
      out.timeToLeave = await full.runTimeToLeaveEmails(now, undefined, requestUrl).catch(() => null);
    })());
  } else if (all.leave) {
    jobs.push(import("@/lib/time-to-leave").then(async (m) => { out.timeToLeave = await m.runTimeToLeaveEmails(now, undefined, requestUrl).catch(() => null); }));
  }
  if (all.booking) {
    jobs.push(import("@/lib/booking-reminder-store").then(async (m) => {
      out.bookingReminders = await m.runBookingReminders().catch(() => null);
    }));
  }
  if (all.travelers) {
    jobs.push(import("@/lib/account-store").then(async (m) => {
      out.travelerReminders = await m.runTravelerDepartureReminders().catch(() => 0);
    }));
  }
  await Promise.all(jobs);
  return out;
}

/** GET /api/cron/flight-status with the same CRON_SECRET rule as the route. */
export async function serveLightCron(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const headers = { "content-type": "application/json", "cache-control": "no-store" };
  if (!secret) return new Response(JSON.stringify({ error: "Not configured." }), { status: 500, headers });
  const { bearerMatches } = await import("@/lib/cron-auth");
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return new Response(JSON.stringify({ error: "Not authorized." }), { status: 401, headers });
  }
  const url = new URL(request.url);
  if (url.searchParams.get("clearBackfill") === "1") {
    const host = url.hostname.toLowerCase();
    const previewHost = host.endsWith(".workers.dev") && host !== "whiteglove.whitegloveitineraries.workers.dev" && !host.endsWith(".whitegloveitineraries.com");
    const previewFlag = process.env.WGI_PREVIEW_BACKFILL_RESET === "1";
    if (!previewHost || !previewFlag) {
      return new Response(JSON.stringify({ error: "Not found." }), { status: 404, headers });
    }
    const cleared = await clearPreviewBackfillMarker();
    return new Response(JSON.stringify({ ok: cleared, cleared: cleared }), { status: cleared ? 200 : 500, headers });
  }
  return new Response(JSON.stringify(await runLightCron(new Date(), request.url)), { status: 200, headers });
}

/** Preview-only: remove the backfill marker so the next cron runs start the backfill again. */
async function clearPreviewBackfillMarker(): Promise<boolean> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return false;
  try {
    const response = await fetch(url.replace(/\/$/, "") + "/pipeline", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["DEL", "white-glove:time-to-leave:backfill-done"],
        ["DEL", "white-glove:time-to-leave:backfill-cursor"],
        ["DEL", "white-glove:time-to-leave:backfill-pending"],
      ]),
    });
    return response.ok;
  } catch {
    return false;
  }
}
