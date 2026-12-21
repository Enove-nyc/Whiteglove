/**
 * "Time to leave" emails for web and email travelers (app 2.1.5 parity, option c).
 *
 * WHAT. An email reminder before each upcoming booked flight, based ONLY on the
 * booked departure time saved on the trip. No live flight status is read and no
 * AeroDataBox call is made (Avraham chose option c: no live flight-status alerts).
 *
 * LEAD TIME. The app's 2, 3 or 4 hour choice is kept only on the phone and is
 * never sent to the server, so every email uses 3 hours (LEAD_HOURS).
 *
 * WHEN. The existing 30-minute cron (/api/cron/flight-status, also the Worker's
 * scheduled() path) runs this after its other work. A reminder is due from
 * LEAD_HOURS before the booked departure until the departure itself. A flight
 * whose departure already passed is never emailed.
 *
 * ONCE PER TRAVELER PER FLIGHT. Each (trip, traveler, email, flight) has one
 * Redis record, white-glove:time-to-leave:<sha256>. Before sending, the run
 * claims it with an atomic Lua step: a record already "sent" is skipped, and a
 * fresh "sending" claim from an overlapping run is skipped. After Resend accepts
 * the email the record becomes "sent" (kept 60 days). If Resend fails, the claim
 * is released so the next run tries again. Resend also receives an
 * Idempotency-Key for the same record, so a crash between acceptance and the
 * "sent" write cannot deliver the same email twice.
 *
 * WHO. Traveling people on the trip who have an email address on their traveler
 * record, plus the address a personal invitation was sent to. A flight kept for
 * one family (unitKey) only reminds that family. A trip that was not published
 * to its travelers is not used.
 *
 * OPT-OUT. An address that unsubscribed from the site's emails
 * (white-glove:alert:<email> with unsubscribedAt), or from time-to-leave emails
 * through the unsubscribe link in the email, is not emailed.
 *
 * LANGUAGE. The one language the server stores for a traveler is the device
 * language the companion app sent to POST /api/push/register (en, es or he),
 * kept on that traveler's push registrations. A due reminder uses the most
 * recently updated registration of that traveler on that trip; a traveler with
 * no registration, or whose language cannot be read, gets English. The copy is
 * in en, es and he, and Hebrew is right-to-left.
 *
 * CANCELED. A flight the organizer marked canceled (cancelled: true) gets no
 * reminder. When it is reinstated (cancelled: false) the reminder is due again
 * if its window is still open.
 *
 * CPU. Each run reads only the departure index (lib/time-to-leave-index.ts) for
 * flights leaving within the next LEAD_HOURS and returns at once when there are
 * none; it does not scan accounts. Each run sends at most MAX_SENDS_PER_RUN
 * emails; anything left is picked up by the next run while still due.
 */

import { createHash } from "node:crypto";
import { redis } from "@/lib/account-core";
import { zoneForAirport, wallToUtcMs } from "@/lib/native-trip-zones";
import { travelerUnitKey, travelersOf, type ItinFlight, type Itinerary } from "@/data/itinerary";

export type LeaveLang = "en" | "es" | "he";
export const LEAD_HOURS = 3;
export const MAX_SENDS_PER_RUN = 10;
const SENT_TTL_SECONDS = 60 * 24 * 3600;
const CLAIM_MS = 5 * 60_000;
const SCAN_BUDGET = 20;

export type LeaveRecipient = { travelerId: string; email: string; unitKey?: string; lang: LeaveLang };

export type LeaveCandidate = {
  ownerEmail: string;
  tripId: string;
  tripTitle: string;
  sharePath: string;
  flight: ItinFlight;
  recipient: LeaveRecipient;
  departureMs: number;
  zone: string;
};

export function isCanceledFlight(flight: Pick<ItinFlight, "cancelled">): boolean {
  return flight.cancelled === true;
}

/** Booked departure as a UTC instant, from the departure airport's zone. Null when unknown. */
export function bookedDepartureMs(flight: Pick<ItinFlight, "from" | "date" | "departTime">): { ms: number; zone: string } | null {
  if (!flight.departTime || !/^\d{2}:\d{2}$/.test(flight.departTime) || !/^\d{4}-\d{2}-\d{2}$/.test(flight.date ?? "")) return null;
  const zone = zoneForAirport(flight.from);
  if (!zone) return null;
  const ms = wallToUtcMs(zone, flight.date, flight.departTime);
  return ms === null ? null : { ms, zone };
}

export function leaveReminderDue(departureMs: number, nowMs: number, leadHours = LEAD_HOURS): boolean {
  return nowMs >= departureMs - leadHours * 3600_000 && nowMs < departureMs;
}

export function leaveRecordKey(c: Pick<LeaveCandidate, "ownerEmail" | "tripId" | "flight" | "recipient">): string {
  const raw = [c.ownerEmail.toLowerCase(), c.tripId, c.recipient.travelerId, c.recipient.email.toLowerCase(), c.flight.id].join("|");
  return "white-glove:time-to-leave:" + createHash("sha256").update(raw).digest("hex").slice(0, 40);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Recipients and due flights for one trip. Pure apart from the clock. */
export function dueLeaveReminders(
  trip: {
    ownerEmail: string;
    tripId: string;
    name?: string;
    shareId?: string;
    itinerary: Itinerary;
    published?: Itinerary;
    travelerShares?: Record<string, string>;
    invitedEmails?: Record<string, string | undefined>;
  },
  nowMs: number,
): LeaveCandidate[] {
  // Only a trip published to its travelers gets reminders (N4).
  if (!trip.published) return [];
  const itin = trip.published;
  const people = travelersOf(itin);
  const recipients: Array<LeaveRecipient & { unit: string }> = [];
  const seen = new Set<string>();
  for (const p of people) {
    const emails = [p.email, trip.invitedEmails?.[p.id]].map((e) => e?.trim().toLowerCase()).filter((e): e is string => Boolean(e && EMAIL.test(e)));
    for (const email of emails) {
      const k = p.id + "|" + email;
      if (seen.has(k)) continue;
      seen.add(k);
      recipients.push({ travelerId: p.id, email, unit: travelerUnitKey(p), lang: "en" });
    }
  }
  const out: LeaveCandidate[] = [];
  for (const flight of itin.flights ?? []) {
    if (isCanceledFlight(flight)) continue;
    const dep = bookedDepartureMs(flight);
    if (!dep || !leaveReminderDue(dep.ms, nowMs)) continue;
    const sentEmails = new Set<string>();
    for (const r of recipients) {
      if (flight.unitKey && flight.unitKey !== r.unit) continue;
      if (sentEmails.has(r.email)) continue;
      sentEmails.add(r.email);
      out.push({
        ownerEmail: trip.ownerEmail,
        tripId: trip.tripId,
        tripTitle: itin.title || trip.name || "",
        sharePath: trip.shareId ? `/i/${encodeURIComponent(trip.shareId)}/app` : "",
        flight,
        recipient: { travelerId: r.travelerId, email: r.email, unitKey: r.unitKey, lang: r.lang },
        departureMs: dep.ms,
        zone: dep.zone,
      });
    }
  }
  return out;
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Latin, IATA and number text inside Hebrew: an ltr isolate keeps it, its arrows and its parentheses in order.
const ltr = (v: string) => `<span dir="ltr" style="unicode-bidi:isolate;">${esc(v)}</span>`;
// Hebrew copy that names the brand: keep "White Glove" as its own ltr run.
const isolateBrand = (v: string) => esc(v).replace(/White Glove/g, '<span dir="ltr" style="unicode-bidi:isolate;">White Glove</span>');
// A trip title inside a Hebrew email takes its direction from its own first letter.
const autoIsolate = (v: string) => `<bdi>${esc(v)}</bdi>`;

const UNSUBSCRIBE_LABEL: Record<LeaveLang, string> = {
  en: "Stop time-to-leave emails",
  es: "Dejar de recibir correos de hora de salida",
  he: "להפסיק לקבל הודעות על זמן היציאה",
};

const COPY: Record<LeaveLang, {
  subject: (flight: string) => string;
  heading: string;
  intro: (hours: number) => string;
  flight: string;
  route: string;
  departs: string;
  reference: string;
  open: string;
  why: string;
}> = {
  en: {
    subject: (f) => `Time to leave for your flight ${f}`.trim(),
    heading: "Time to leave",
    intro: (h) => `Your flight leaves in about ${h} ${h === 1 ? "hour" : "hours"}. It is time to get ready to leave for the airport.`,
    flight: "Flight",
    route: "Route",
    departs: "Departs",
    reference: "Booking reference",
    open: "Open your trip",
    why: "You are getting this because this flight is on your White Glove trip. Times are the booked times, local to the departure airport.",
  },
  es: {
    subject: (f) => `Es hora de salir para tu vuelo ${f}`.trim(),
    heading: "Es hora de salir",
    intro: (h) => `Tu vuelo sale en unas ${h} ${h === 1 ? "hora" : "horas"}. Es hora de prepararte para salir al aeropuerto.`,
    flight: "Vuelo",
    route: "Ruta",
    departs: "Sale",
    reference: "Referencia de la reserva",
    open: "Abrir tu viaje",
    why: "Recibes este correo porque este vuelo está en tu viaje de White Glove. Las horas son las reservadas, en la hora local del aeropuerto de salida.",
  },
  he: {
    subject: (f) => `הגיע הזמן לצאת לטיסה ${f}`.trim(),
    heading: "הגיע הזמן לצאת",
    intro: (h) => `הטיסה שלך יוצאת בעוד כ־${h} ${h === 1 ? "שעה" : "שעות"}. זה הזמן להתכונן ליציאה לשדה התעופה.`,
    flight: "טיסה",
    route: "מסלול",
    departs: "יציאה",
    reference: "מספר הזמנה",
    open: "פתיחת הטיול שלך",
    why: "ההודעה נשלחה כי הטיסה הזו נמצאת בטיול שלך ב־White Glove. השעות הן השעות שהוזמנו, לפי השעון המקומי בשדה התעופה של היציאה.",
  },
};

function formatDay(date: string, lang: LeaveLang): string {
  const d = new Date(date + "T12:00:00Z");
  if (Number.isNaN(d.getTime())) return date;
  const locale = lang === "he" ? "he-IL" : lang === "es" ? "es-ES" : "en-US";
  return new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(d);
}

function formatClockLocal(time: string, lang: LeaveLang): string {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || lang !== "en") return time;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

export function flightLabel(f: Pick<ItinFlight, "airline" | "flightNo">): string {
  const airline = f.airline?.trim() ?? "";
  const no = f.flightNo?.trim() ?? "";
  // A flight number that already starts with the airline code is not prefixed twice.
  if (airline && no && no.toLowerCase().replace(/\s+/g, "").startsWith(airline.toLowerCase().replace(/\s+/g, ""))) return no;
  return [airline, no].filter(Boolean).join(" ");
}

/** Booking references are masked in the email, like codes in push previews: only the last 2 characters stay. */
export function maskBookingReference(reference: string): string {
  const chars = Array.from(reference.trim());
  if (chars.length <= 2) return "\u2022".repeat(chars.length);
  return "\u2022".repeat(Math.min(6, chars.length - 2)) + chars.slice(-2).join("");
}

export function renderTimeToLeaveEmail(c: LeaveCandidate, leadHours = LEAD_HOURS, unsubscribeUrl?: string, origin = "https://www.whitegloveitineraries.com"): { subject: string; html: string; text: string } {
  const lang = c.recipient.lang;
  const t = COPY[lang];
  const rtl = lang === "he";
  const label = flightLabel(c.flight);
  const route = `${c.flight.from.toUpperCase()} → ${c.flight.to.toUpperCase()}`;
  const when = `${formatDay(c.flight.date, lang)}, ${formatClockLocal(c.flight.departTime ?? "", lang)}`;
  const url = c.sharePath ? `${origin}${c.sharePath}${lang !== "en" ? `?lang=${lang}` : ""}` : `${origin}/app`;
  // The gap between label and value sits on the side that faces the value: right in ltr, left in rtl.
  const labelPad = rtl ? "padding:4px 0 4px 12px;" : "padding:4px 12px 4px 0;";
  const row = (name: string, value: string) =>
    `<tr><td style="${labelPad}color:#555;white-space:nowrap;">${esc(name)}</td><td style="padding:4px 0;color:#1F2E5C;font-weight:bold;">${value}</td></tr>`;
  // A full document, so email clients get dir and lang on the root element.
  const html =
    `<!DOCTYPE html><html dir="${rtl ? "rtl" : "ltr"}" lang="${lang}"><head><meta charset="utf-8"></head>` +
    `<body dir="${rtl ? "rtl" : "ltr"}" style="margin:0;padding:0;">` +
    `<div dir="${rtl ? "rtl" : "ltr"}" lang="${lang}" style="font-family:Arial,sans-serif;font-size:15px;color:#333;text-align:${rtl ? "right" : "left"};">` +
    `<h2 style="font-family:Georgia,serif;color:#1F2E5C;margin:0 0 12px;">${esc(t.heading)}</h2>` +
    (c.tripTitle ? `<p style="margin:0 0 8px;"><strong>${rtl ? autoIsolate(c.tripTitle) : esc(c.tripTitle)}</strong></p>` : "") +
    `<p style="margin:0 0 12px;">${esc(t.intro(leadHours))}</p>` +
    `<table role="presentation" dir="${rtl ? "rtl" : "ltr"}" style="border-collapse:collapse;font-size:15px;margin:0 0 16px;">` +
    (label ? row(t.flight, ltr(label)) : "") +
    row(t.route, ltr(route)) +
    row(t.departs, rtl ? `<span dir="rtl" style="unicode-bidi:isolate;">${esc(when)}</span>` : esc(when)) +
    (c.flight.confirmation ? row(t.reference, ltr(maskBookingReference(c.flight.confirmation))) : "") +
    `</table>` +
    `<p style="margin:0 0 16px;"><a href="${esc(url)}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">${esc(t.open)}</a></p>` +
    `<p style="font-size:12px;color:#777;margin:0;">${rtl ? isolateBrand(t.why) : esc(t.why)}</p>` +
    (unsubscribeUrl ? `<p style="font-size:12px;color:#777;margin:8px 0 0;"><a href="${esc(unsubscribeUrl)}" style="color:#777;">${esc(UNSUBSCRIBE_LABEL[lang])}</a></p>` : "") +
    `</div></body></html>`;
  const text =
    `${t.heading}\n\n` +
    (c.tripTitle ? `${c.tripTitle}\n` : "") +
    `${t.intro(leadHours)}\n\n` +
    (label ? `${t.flight}: ${label}\n` : "") +
    `${t.route}: ${route}\n${t.departs}: ${when}\n` +
    (c.flight.confirmation ? `${t.reference}: ${maskBookingReference(c.flight.confirmation)}\n` : "") +
    `\n${t.open}: ${url}\n\n${t.why}${unsubscribeUrl ? `\n\n${UNSUBSCRIBE_LABEL[lang]}: ${unsubscribeUrl}` : ""}`;
  return { subject: t.subject(label), html, text };
}

/** Atomic claim: 1 = claimed by this run, 0 = already sent or claimed by another run. */
const CLAIM_SCRIPT =
  "local v = redis.call('GET', KEYS[1]) " +
  "if v == 'sent' then return 0 end " +
  "if v then local ts = tonumber(string.match(v, '^sending:(%d+)')) if ts and tonumber(ARGV[1]) - ts < tonumber(ARGV[2]) then return 0 end end " +
  "redis.call('SET', KEYS[1], 'sending:' .. ARGV[1], 'PX', ARGV[2]) return 1";

export type LeaveStore = {
  claim(key: string, nowMs: number): Promise<boolean>;
  markSent(key: string): Promise<void>;
  release(key: string): Promise<void>;
  optedOut(email: string): Promise<boolean>;
};

export const redisLeaveStore: LeaveStore = {
  async claim(key, nowMs) {
    const res = await redis<number>(["EVAL", CLAIM_SCRIPT, 1, key, nowMs, CLAIM_MS]);
    if (!res) throw new Error("Time to leave storage unavailable");
    return Number(res.result) === 1;
  },
  async markSent(key) {
    await redis(["SET", key, "sent", "EX", SENT_TTL_SECONDS]);
  },
  async release(key) {
    await redis(["DEL", key]);
  },
  async optedOut(email) {
    const { optedOutOfLeaveEmails } = await import("@/lib/time-to-leave-unsubscribe");
    if (await optedOutOfLeaveEmails(email).catch(() => false)) return true;
    const raw = await redis<string | null>(["GET", `white-glove:alert:${email.trim().toLowerCase()}`]);
    if (!raw || !raw.result) return false;
    try {
      return Boolean((JSON.parse(raw.result) as { unsubscribedAt?: string }).unsubscribedAt);
    } catch {
      return false;
    }
  },
};

export type LeaveSender = (to: string, mail: { subject: string; html: string; text: string }, idempotencyKey: string, unsubscribeUrl?: string) => Promise<boolean>;

export type LeaveRunResult = { due: number; sent: number; skipped: number; failed: number; deferred: number; reasons?: string[] };

/** Send the due reminders from a prepared candidate list. Exported for tests. */
export async function sendDueLeaveReminders(
  candidates: LeaveCandidate[],
  store: LeaveStore,
  send: LeaveSender,
  nowMs: number,
  maxSends = MAX_SENDS_PER_RUN,
  requestUrl?: string | null,
): Promise<LeaveRunResult> {
  const result: LeaveRunResult = { due: candidates.length, sent: 0, skipped: 0, failed: 0, deferred: 0 };
  for (const c of candidates) {
    if (result.sent + result.failed >= maxSends) {
      result.deferred += 1;
      continue;
    }
    const key = leaveRecordKey(c);
    try {
      if (await store.optedOut(c.recipient.email)) {
        result.skipped += 1;
        continue;
      }
      if (!(await store.claim(key, nowMs))) {
        result.skipped += 1;
        continue;
      }
      const { leaveUnsubscribeUrl, leaveLinkOrigin } = await import("@/lib/time-to-leave-unsubscribe");
      const origin = leaveLinkOrigin(requestUrl);
      const ok = await send(c.recipient.email, renderTimeToLeaveEmail(c, LEAD_HOURS, leaveUnsubscribeUrl(c.recipient.email, c.recipient.lang, origin) ?? undefined, origin), key, leaveUnsubscribeUrl(c.recipient.email, c.recipient.lang, origin) ?? undefined).catch(() => false);
      if (ok) {
        await store.markSent(key);
        result.sent += 1;
      } else {
        await store.release(key);
        console.error("[cron] time-to-leave send failed");
        result.failed += 1;
      }
    } catch (error) {
      console.error("[cron] time-to-leave failed", error instanceof Error ? error.message : "unknown");
      result.failed += 1;
    }
  }
  return result;
}

type TripRow = {
  id: string;
  name?: string;
  shareId?: string;
  itinerary: Itinerary;
  travelerShares?: Record<string, string>;
  travelerPublication?: { itinerary: Itinerary };
};

/**
 * The cron entry. Reads only the departure index entries leaving within the
 * next LEAD_HOURS and returns at once when there are none, so an idle run
 * costs one Upstash read (plus one bounded backfill step until the one-time
 * backfill is done). Never throws.
 */
export async function runTimeToLeaveEmails(now = new Date(), deps?: { store?: LeaveStore; send?: LeaveSender }, requestUrl?: string | null): Promise<LeaveRunResult | null> {
  try {
    const { backfillLeaveIndexStep, dueIndexEntries, dropLeaveIndexMembers } = await import("@/lib/time-to-leave-index");
    const { getAccountData, withTrips } = await import("@/lib/account-store");
    const { readJson, travelerShareKey } = await import("@/lib/account-core");
    const store = deps?.store ?? redisLeaveStore;
    const send: LeaveSender = deps?.send ?? (async (to, mail, idem, unsubscribeUrl) => {
      const { sendTimeToLeaveEmail } = await import("@/lib/email");
      return sendTimeToLeaveEmail(to, mail, idem, unsubscribeUrl);
    });
    const nowMs = now.getTime();
    await backfillLeaveIndexStep(nowMs);
    const due = await dueIndexEntries(nowMs, LEAD_HOURS * 3600_000);
    if (!due.length) return { due: 0, sent: 0, skipped: 0, failed: 0, deferred: 0 };
    const byTrip = new Map<string, Set<string>>();
    for (const d of due) {
      const k = d.ownerEmail + "\n" + d.tripId;
      byTrip.set(k, (byTrip.get(k) ?? new Set<string>()).add(d.flightId));
    }
    const dataOf = new Map<string, Awaited<ReturnType<typeof getAccountData>> | null>();
    const candidates: LeaveCandidate[] = [];
    let dropped = 0;
    for (const [k, flightIds] of byTrip) {
      const [ownerEmail, tripId] = k.split("\n");
      if (!dataOf.has(ownerEmail)) dataOf.set(ownerEmail, await getAccountData(ownerEmail).catch(() => null));
      const data = dataOf.get(ownerEmail);
      const trip = data ? (withTrips(data).trips as TripRow[]).find((t) => t.id === tripId) : undefined;
      if (!data || !trip) {
        // Deleted account or trip: drop its due index entries and do not count them.
        const stale = due.filter((d) => d.ownerEmail === ownerEmail && d.tripId === tripId)
          .map((d) => JSON.stringify([d.ownerEmail, d.tripId, d.flightId]));
        await dropLeaveIndexMembers(stale);
        dropped += stale.length;
        continue;
      }
      const invitedEmails: Record<string, string | undefined> = {};
      for (const [travelerId, share] of Object.entries(trip.travelerShares ?? {})) {
        const rec = await readJson<{ invitedEmail?: string }>(travelerShareKey(share)).catch(() => null);
        if (rec?.invitedEmail) invitedEmails[travelerId] = rec.invitedEmail;
      }
      const list = dueLeaveReminders({
        ownerEmail,
        tripId: trip.id,
        name: trip.name,
        shareId: trip.shareId,
        itinerary: trip.itinerary,
        published: trip.travelerPublication?.itinerary,
        travelerShares: trip.travelerShares,
        invitedEmails,
      }, nowMs);
      candidates.push(...list.filter((c) => flightIds.has(c.flight.id)));
      const publishedFlights = trip.travelerPublication?.itinerary?.flights ?? [];
      const liveFlights = new Set(publishedFlights.filter((f) => f.cancelled !== true).map((f) => f.id));
      const gone = [...flightIds].filter((id) => !liveFlights.has(id))
        .map((flightId) => JSON.stringify([ownerEmail, tripId, flightId]));
      if (gone.length) {
        await dropLeaveIndexMembers(gone);
        dropped += gone.length;
      }
    }
    await applyRecipientLanguages(candidates);
    const sentResult = await sendDueLeaveReminders(candidates, store, send, nowMs, MAX_SENDS_PER_RUN, requestUrl);
    if (dropped) {
      sentResult.due += dropped;
      sentResult.skipped += dropped;
      sentResult.reasons = [...(sentResult.reasons ?? []), "dropped"];
    }
    return sentResult;
  } catch (error) {
    console.error("[cron] time-to-leave failed", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

/* ---- language ------------------------------------------------------------------ */

function hashOf(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1]);
  } else if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) out[k] = String(v);
  }
  return out;
}

/** The language of the most recently updated push registration, or null. */
export function localeFromRegistrations(rows: Record<string, string>): LeaveLang | null {
  let best: { at: number; lang: LeaveLang } | null = null;
  for (const value of Object.values(rows)) {
    try {
      const reg = JSON.parse(value) as { locale?: unknown; updatedAt?: unknown };
      const lang = reg.locale === "he" || reg.locale === "es" ? reg.locale : "en";
      const at = typeof reg.updatedAt === "number" ? reg.updatedAt : 0;
      if (!best || at >= best.at) best = { at, lang };
    } catch { /* skip a damaged row */ }
  }
  return best?.lang ?? null;
}

/**
 * Sets each due reminder's language from the traveler's push registrations on
 * that trip. Reads only; a trip whose roster was never opened is left in
 * English. Never throws.
 */
export async function applyRecipientLanguages(candidates: LeaveCandidate[]): Promise<void> {
  if (!candidates.length) return;
  try {
    const { rpipe, tripGroup, emailMemberId, IK } = await import("@/lib/traveler-identity");
    const trips = new Map<string, LeaveCandidate[]>();
    for (const c of candidates) {
      const k = c.ownerEmail + "\n" + c.tripId;
      trips.set(k, [...(trips.get(k) ?? []), c]);
    }
    for (const list of trips.values()) {
      const group = await tripGroup(list[0].ownerEmail, list[0].tripId);
      const [byTravelerRaw] = await rpipe([["HGETALL", IK.byTraveler(group)]]);
      const byTraveler = hashOf(byTravelerRaw);
      const organizerId = await emailMemberId(group, list[0].ownerEmail);
      const memberOf = (travelerId: string) => byTraveler[travelerId] ?? (travelerId === "organizer" ? organizerId : undefined);
      const ids = [...new Set(list.map((c) => memberOf(c.recipient.travelerId)).filter((m): m is string => Boolean(m)))];
      if (!ids.length) continue;
      const regs = await rpipe(ids.map((m) => ["HGETALL", "white-glove:fcm:reg:" + group + ":" + m]));
      const langOf = new Map<string, LeaveLang>();
      ids.forEach((m, i) => {
        const lang = localeFromRegistrations(hashOf(regs[i]));
        if (lang) langOf.set(m, lang);
      });
      for (const c of list) {
        const m = memberOf(c.recipient.travelerId);
        c.recipient.lang = (m && langOf.get(m)) || "en";
      }
    }
  } catch { /* English stays */ }
}
