/**
 * Prepared time-to-leave emails, written when the departure index is written.
 *
 * The cron used to load the itinerary, time zones, recipients and languages
 * when a flight became due, which cost 30-46 ms of CPU. Here that work runs on
 * the save (and in the one-time backfill), and the result is stored beside the
 * index:
 *
 *   white-glove:time-to-leave:prepared:<member>   JSON PreparedFlight
 *
 * The member is the index member, JSON [ownerEmail, tripId, flightId]. The
 * stored copy holds each recipient's address, record key (idempotency key),
 * language and unsubscribe token, plus the rendered email in that language
 * with {{ORIGIN}} where the site origin goes. The cron then only reads,
 * claims, and sends (lib/time-to-leave-send.ts).
 */

import { redis, redisPipeline } from "@/lib/account-core";
import type { Itinerary } from "@/data/itinerary";

export const PREPARED_PREFIX = "white-glove:time-to-leave:prepared:";
export const ORIGIN_PLACEHOLDER = "{{ORIGIN}}";
const KEEP_PAST_MS = 24 * 3600_000;

export type PreparedRecipient = {
  email: string;
  recordKey: string;
  lang: "en" | "es" | "he";
  token: string | null;
  subject: string;
  html: string;
  text: string;
};

export type PreparedFlight = { v: 1; departureMs: number; recipients: PreparedRecipient[] };

type TripLike = {
  id: string;
  name?: string;
  shareId?: string;
  itinerary?: Itinerary;
  travelerShares?: Record<string, string>;
  travelerPublication?: { itinerary: Itinerary };
};
type DataLike = { trips?: TripLike[]; itinerary?: Itinerary };

export function preparedKey(member: string): string {
  return PREPARED_PREFIX + member;
}

/** Build the prepared emails for every upcoming published flight of one account. Never throws. */
export async function prepareAccountLeaveEmails(owner: string, data: DataLike | null | undefined, members: string[], nowMs = Date.now()): Promise<void> {
  try {
    const normalized = owner.toLowerCase();
    const ttl = await import("@/lib/time-to-leave");
    const { leaveUnsubscribeToken } = await import("@/lib/time-to-leave-unsubscribe");
    const { redis: get } = await import("@/lib/account-core");
    const trips: TripLike[] = data?.trips?.length ? data.trips : data?.itinerary ? [{ id: "legacy", itinerary: data.itinerary }] : [];
    const byMember = new Map<string, PreparedFlight>();
    const candidates: import("@/lib/time-to-leave").LeaveCandidate[] = [];
    const memberOfCandidate = new Map<import("@/lib/time-to-leave").LeaveCandidate, string>();
    for (const trip of trips) {
      const published = trip.travelerPublication?.itinerary;
      if (!published) continue;
      const invitedEmails: Record<string, string | undefined> = {};
      for (const [travelerId, share] of Object.entries(trip.travelerShares ?? {})) {
        const raw = (await get<string | null>(["GET", "white-glove:traveler-share:" + share]).catch(() => null))?.result;
        if (!raw) continue;
        try {
          const rec = JSON.parse(raw) as { invitedEmail?: string };
          if (rec.invitedEmail) invitedEmails[travelerId] = rec.invitedEmail;
        } catch { /* skip */ }
      }
      for (const flight of published.flights ?? []) {
        const dep = ttl.bookedDepartureMs(flight);
        if (!dep) continue;
        // Ask for the recipients as if the reminder were due one minute before departure.
        const list = ttl.dueLeaveReminders({
          ownerEmail: normalized,
          tripId: trip.id,
          name: trip.name,
          shareId: trip.shareId,
          itinerary: trip.itinerary ?? published,
          published,
          travelerShares: trip.travelerShares,
          invitedEmails,
        }, dep.ms - 60_000).filter((c) => c.flight.id === flight.id);
        const member = JSON.stringify([normalized, trip.id, flight.id]);
        for (const c of list) {
          candidates.push(c);
          memberOfCandidate.set(c, member);
        }
        if (!byMember.has(member)) byMember.set(member, { v: 1, departureMs: dep.ms, recipients: [] });
      }
    }
    await ttl.applyRecipientLanguages(candidates);
    for (const c of candidates) {
      const member = memberOfCandidate.get(c)!;
      const entry = byMember.get(member)!;
      const token = leaveUnsubscribeToken(c.recipient.email);
      const placeholder = token ? ORIGIN_PLACEHOLDER + "/unsubscribe/time-to-leave?token=" + encodeURIComponent(token) + (c.recipient.lang !== "en" ? "&lang=" + c.recipient.lang : "") : undefined;
      const mail = ttl.renderTimeToLeaveEmail(c, ttl.LEAD_HOURS, placeholder, ORIGIN_PLACEHOLDER);
      entry.recipients.push({ email: c.recipient.email, recordKey: ttl.leaveRecordKey(c), lang: c.recipient.lang, token, ...mail });
    }
    const commands: (string | number)[][] = [];
    const wanted = new Set(members);
    for (const [member, entry] of byMember) {
      if (!wanted.has(member)) continue;
      const ttlSeconds = Math.max(3600, Math.ceil((entry.departureMs + KEEP_PAST_MS - nowMs) / 1000));
      commands.push(["SET", preparedKey(member), JSON.stringify(entry), "EX", ttlSeconds]);
    }
    if (commands.length) await redisPipeline(commands);
  } catch {
    /* the cron falls back to building the email itself when no prepared copy exists */
  }
}

export async function deletePrepared(members: string[]): Promise<void> {
  if (!members.length) return;
  try {
    await redis(["DEL", ...members.map(preparedKey)]);
  } catch { /* expires on its own */ }
}

const LEAD_MS = 3 * 3600_000;

/** Build prepared copies for due flights that do not have one. Never throws. */
export async function prepareDueLeaveEmails(nowMs = Date.now()): Promise<void> {
  try {
    const rows = await redisPipeline<unknown>([
      ["ZRANGEBYSCORE", "white-glove:time-to-leave:index", "(" + nowMs, nowMs + LEAD_MS, "LIMIT", 0, 20],
    ]);
    const members = Array.isArray(rows?.[0]) ? (rows![0] as string[]).map(String) : [];
    const missingByOwner = new Map<string, string[]>();
    for (const member of members) {
      const existing = (await redis<string | null>(["GET", preparedKey(member)]))?.result;
      if (existing) continue;
      try {
        const owner = String((JSON.parse(member) as [string])[0] ?? "").toLowerCase();
        if (!owner) continue;
        const list = missingByOwner.get(owner) ?? [];
        list.push(member);
        missingByOwner.set(owner, list);
      } catch {
        /* damaged member */
      }
    }
    for (const [owner, missing] of missingByOwner) {
      const raw = (await redis<string | null>(["GET", "white-glove:account-data:" + owner]))?.result;
      if (!raw) continue;
      try {
        await prepareAccountLeaveEmails(owner, JSON.parse(raw) as DataLike, missing, nowMs);
      } catch {
        /* skip damaged data */
      }
    }
  } catch {
    /* the send path reports nothing sent if the copy is still missing */
  }
}
