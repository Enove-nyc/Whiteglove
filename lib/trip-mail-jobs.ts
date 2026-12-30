/**
 * F-005 cancellation reminders and F-036 morning daily summaries.
 * Uses the existing Resend sender. A Redis mark stops a second send.
 * Each run reads a small SCAN slice so the free cron stays light.
 */

const DATA_PREFIX = "white-glove:account-data:";
const SENT_PREFIX = "white-glove:trip-mail:";
const CURSOR_KEY = "white-glove:trip-mail:cursor";

type Stay = { id?: string; name?: string; freeCancelUntil?: string; notes?: string; checkIn?: string };
type Stop = { name?: string; date?: string; startTime?: string };
type Trip = { id?: string; name?: string; itinerary?: { lodging?: Stay[]; activities?: Stop[]; startDate?: string; endDate?: string } };
type Data = { trips?: Trip[]; itinerary?: Trip["itinerary"] };

function cfg(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function redis<T>(command: (string | number)[]): Promise<T | null> {
  const c = cfg();
  if (!c) return null;
  try {
    const res = await fetch(c.url, {
      method: "POST",
      headers: { Authorization: "Bearer " + c.token, "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { result?: T };
    return body.result ?? null;
  } catch {
    return null;
  }
}

function deadlineOf(stay: Stay): string {
  if (stay.freeCancelUntil && /^\d{4}-\d{2}-\d{2}$/.test(stay.freeCancelUntil)) return stay.freeCancelUntil;
  const match = (stay.notes ?? "").match(/free cancellation(?: until| by)?\s+(\d{4}-\d{2}-\d{2})/i);
  return match?.[1] ?? "";
}

function addDays(iso: string, days: number): string {
  const ms = Date.parse(iso + "T00:00:00Z") + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

async function markOnce(key: string): Promise<boolean> {
  const wrote = await redis<string | null>(["SET", key, "1", "NX", "EX", 60 * 60 * 24 * 40]);
  return wrote === "OK";
}

async function sendMail(to: string, subject: string, text: string, idem: string): Promise<boolean> {
  const { sendTripNoticeEmail } = await import("@/lib/email");
  const result = await sendTripNoticeEmail(to, subject, text, idem);
  return result.ok;
}

function tripsOf(data: Data): Trip[] {
  if (data.trips?.length) return data.trips;
  return data.itinerary ? [{ id: "current", itinerary: data.itinerary }] : [];
}

export type TripMailPreview = { kind: "cancel" | "daily"; to: string; subject: string; stay?: string };
export type TripMailResult = { cancel: number; daily: number; scanned: number; dryRun?: boolean; wouldSend?: TripMailPreview[] };

export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "***";
  return email[0] + "***" + email.slice(at);
}

function stayKey(stay: Stay, index: number): string {
  const id = (stay.id || "").trim();
  if (id) return id;
  return [stay.name || "stay", stay.checkIn || "", String(index)].join("|");
}

/** Morning window: 13:00–14:00 UTC, the same hour the daily notifications use. */
export function inMorningWindow(now = new Date()): boolean {
  const hour = now.getUTCHours();
  return hour === 13;
}

export async function runTripMailJobs(now = new Date(), options: { dryRun?: boolean } = {}): Promise<TripMailResult> {
  const dryRun = options.dryRun === true;
  const out: TripMailResult = dryRun ? { cancel: 0, daily: 0, scanned: 0, dryRun: true, wouldSend: [] } : { cancel: 0, daily: 0, scanned: 0 };
  const today = now.toISOString().slice(0, 10);
  const soon = addDays(today, 3);
  const morning = inMorningWindow(now);
  // Small chunk per run with cursor in Redis so each run stays within Workers Free 10 ms CPU.
  let cursor = dryRun ? "0" : ((await redis<string>(["GET", CURSOR_KEY])) || "0");
  const keys: string[] = [];
  const maxSteps = dryRun ? 8 : 4;
  const maxKeys = dryRun ? 25 : 15;
  for (let step = 0; step < maxSteps && keys.length < maxKeys; step++) {
    const scanned = await redis<[string, string[]]>(["SCAN", cursor, "MATCH", DATA_PREFIX + "*", "COUNT", 25]);
    if (!scanned) break;
    for (const k of scanned[1] ?? []) {
      if (k.slice(DATA_PREFIX.length).includes("@")) keys.push(k);
    }
    cursor = scanned[0] || "0";
    if (cursor === "0") break;
  }
  if (!dryRun) await redis(["SET", CURSOR_KEY, cursor]);
  let raws: (string | null)[] = [];
  if (keys.length) {
    const mget = await redis<(string | null)[]>(["MGET", ...keys]);
    raws = Array.isArray(mget) && mget.length === keys.length ? mget : await Promise.all(keys.map((k) => redis<string>(["GET", k])));
  }
  for (let idx = 0; idx < keys.length; idx++) {
    const key = keys[idx];
    const email = key.slice(DATA_PREFIX.length);
    const raw = raws[idx];
    if (!raw) continue;
    let data: Data;
    try { data = JSON.parse(raw) as Data; } catch { continue; }
    out.scanned += 1;
    for (const trip of tripsOf(data)) {
      const itin = trip.itinerary;
      if (!itin) continue;
      for (const [index, stay] of (itin.lodging ?? []).entries()) {
        const until = deadlineOf(stay);
        if (!until || until < today || until > soon) continue;
        const stayId = stayKey(stay, index);
        const id = SENT_PREFIX + "cancel:" + email + ":" + (trip.id || "trip") + ":" + stayId + ":" + until;
        const name = stay.name || "your stay";
        const subject = "Free cancellation ends " + until;
        if (dryRun) {
          out.wouldSend!.push({ kind: "cancel", to: maskEmail(email), subject, stay: name });
          out.cancel += 1;
          continue;
        }
        if (!(await markOnce(id))) continue;
        const ok = await sendMail(
          email,
          subject,
          "Free cancellation for " + name + " ends on " + until + ". Open your itinerary if you still need to change or cancel.",
          "cancel/" + email + "/" + stayId + "/" + until + "/" + (trip.id || "trip"),
        );
        if (ok) out.cancel += 1;
        else await redis(["DEL", id]);
      }
      if (!morning) continue;
      const start = itin.startDate || "";
      const end = itin.endDate || start;
      if (!start || today < start || (end && today > end)) continue;
      const dailyId = SENT_PREFIX + "daily:" + email + ":" + (trip.id || "trip") + ":" + today;
      if (dryRun) {
        out.wouldSend!.push({ kind: "daily", to: maskEmail(email), subject: "Today on your trip" });
        out.daily += 1;
        continue;
      }
      if (!(await markOnce(dailyId))) continue;
      const stops = (itin.activities ?? []).filter((stop) => stop.date === today);
      const lines = stops.length
        ? stops.map((stop) => (stop.startTime ? stop.startTime + " " : "") + (stop.name || "Stop")).join("\n")
        : "Nothing planned for today.";
      const ok = await sendMail(
        email,
        "Today on your trip",
        (trip.name ? trip.name + "\n\n" : "") + lines,
        "daily/" + email + "/" + (trip.id || "trip") + "/" + today,
      );
      if (ok) out.daily += 1;
      else await redis(["DEL", dailyId]);
    }
  }
  return out;
}
