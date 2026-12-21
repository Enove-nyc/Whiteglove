/**
 * Index of upcoming booked flight departures for the time-to-leave emails.
 *
 * The cron used to scan every account on every run. Instead, a sorted set in
 * the existing Upstash holds one entry per upcoming flight of a published trip,
 * scored by the booked departure (UTC ms):
 *
 *   white-glove:time-to-leave:index          zset   member -> departure ms
 *   white-glove:time-to-leave:index-owner:<owner>  set  that owner's members
 *
 * A member is JSON [ownerEmail, tripId, flightId]. The index is rewritten for
 * an account whenever its data is written (writeJson in lib/account-core.ts),
 * which covers flights saved, edited, canceled or reinstated, and trips
 * published, unpublished or deleted. Deleting an account removes its entries.
 *
 * Existing trips are added by a bounded backfill: each cron run indexes a few
 * accounts (BACKFILL_ACCOUNTS_PER_RUN) from a stored cursor until every account
 * has been seen once, then sets a done marker.
 */

import { redis, redisPipeline } from "@/lib/account-core";
import { bookedDepartureMs } from "@/lib/time-to-leave";
import type { Itinerary } from "@/data/itinerary";

export const LEAVE_INDEX_KEY = "white-glove:time-to-leave:index";
const ownerKey = (owner: string) => "white-glove:time-to-leave:index-owner:" + owner.toLowerCase();
const BACKFILL_CURSOR_KEY = "white-glove:time-to-leave:backfill-cursor";
const BACKFILL_DONE_KEY = "white-glove:time-to-leave:backfill-done";
export const BACKFILL_ACCOUNTS_PER_RUN = 1;
const DATA_PREFIX = "white-glove:account-data:";
/** Entries whose departure passed more than a day ago are dropped. */
const KEEP_PAST_MS = 24 * 3600_000;

type TripLike = { id: string; itinerary?: Itinerary; travelerPublication?: { itinerary: Itinerary } };
type DataLike = { trips?: TripLike[]; itinerary?: Itinerary };

export type IndexEntry = { member: string; departureMs: number };

/** Upcoming flights of an account's published trips. Pure. */
export function indexEntriesForAccount(owner: string, data: DataLike | null | undefined, nowMs: number): IndexEntry[] {
  const out: IndexEntry[] = [];
  const trips: TripLike[] = data?.trips?.length ? data.trips : data?.itinerary ? [{ id: "legacy", itinerary: data.itinerary }] : [];
  for (const trip of trips) {
    // Only a trip published to its travelers gets reminders (N4).
    const itin = trip.travelerPublication?.itinerary;
    if (!itin) continue;
    for (const flight of itin.flights ?? []) {
      if (flight.cancelled === true) continue;
      const dep = bookedDepartureMs(flight);
      if (!dep || dep.ms < nowMs - KEEP_PAST_MS) continue;
      out.push({ member: JSON.stringify([owner.toLowerCase(), trip.id, flight.id]), departureMs: dep.ms });
    }
  }
  return out;
}

/** Rewrite one account's index entries from its stored data. Never throws. */
export async function reindexAccountDepartures(owner: string, data: DataLike | null | undefined, nowMs = Date.now(), prepare = true): Promise<void> {
  try {
    const normalized = owner.toLowerCase();
    const entries = indexEntriesForAccount(normalized, data, nowMs);
    const before = await membersOwnedBy(normalized);
    const keep = new Set(entries.map((e) => e.member));
    const remove = before.filter((m) => !keep.has(m));
    const commands: (string | number)[][] = [];
    if (remove.length) {
      const { deletePrepared } = await import("@/lib/time-to-leave-prepared");
      await deletePrepared(remove);
      commands.push(["ZREM", LEAVE_INDEX_KEY, ...remove]);
      commands.push(["SREM", ownerKey(normalized), ...remove]);
    }
    if (entries.length) {
      commands.push(["ZADD", LEAVE_INDEX_KEY, ...entries.flatMap((e) => [e.departureMs, e.member])]);
      commands.push(["SADD", ownerKey(normalized), ...entries.map((e) => e.member)]);
    }
    if (commands.length) await redisPipeline(commands);
    // Prepare the emails now, so a due cron run does no itinerary or time-zone work.
    if (prepare && entries.length) {
      const { prepareAccountLeaveEmails } = await import("@/lib/time-to-leave-prepared");
      await prepareAccountLeaveEmails(normalized, data, entries.map((e) => e.member), nowMs);
    }
  } catch {
    /* the index is rebuilt on the next save or by the backfill */
  }
}

/** Index members for one owner, including any that are missing from the owner set. */
async function membersOwnedBy(owner: string): Promise<string[]> {
  const normalized = owner.toLowerCase();
  const listed = (await redis<string[]>(["SMEMBERS", ownerKey(normalized)]))?.result ?? [];
  const all = (await redis<string[]>(["ZRANGE", LEAVE_INDEX_KEY, "0", "-1"]))?.result ?? [];
  const found = new Set(listed);
  for (const member of all) {
    try {
      const parts = JSON.parse(member) as unknown;
      if (Array.isArray(parts) && String(parts[0] ?? "").toLowerCase() === normalized) found.add(member);
    } catch {
      /* ignore a damaged member */
    }
  }
  return [...found];
}

/** Remove every index entry of a deleted account. Never throws. */
export async function removeAccountDepartures(owner: string): Promise<void> {
  try {
    const normalized = owner.toLowerCase();
    const members = await membersOwnedBy(normalized);
    if (members.length) {
      await redis(["ZREM", LEAVE_INDEX_KEY, ...members]);
      const { deletePrepared } = await import("@/lib/time-to-leave-prepared");
      await deletePrepared(members);
    }
    await redis(["DEL", ownerKey(normalized)]);
  } catch {
    /* stale entries are dropped when read */
  }
}

/** Called after a JSON write; updates the index when the key is account data. */
export async function afterJsonWrite(key: string, value: unknown): Promise<void> {
  if (!key.startsWith(DATA_PREFIX)) return;
  await reindexAccountDepartures(key.slice(DATA_PREFIX.length), value as DataLike);
}

/** Called after a key delete; clears the index when the key is account data. */
export async function afterKeyDelete(key: string): Promise<void> {
  if (!key.startsWith(DATA_PREFIX)) return;
  await removeAccountDepartures(key.slice(DATA_PREFIX.length));
}

const BACKFILL_PENDING_KEY = "white-glove:time-to-leave:backfill-pending";
/** Cached per isolate once the one-time backfill is complete, so later runs skip the marker read. */
let backfillDoneHere = false;

/**
 * One bounded backfill step: indexes at most `limit` accounts. SCAN returns a
 * whole batch, so keys beyond the limit are kept in a pending list and handled
 * by the next runs before the cursor moves on. Returns true once complete.
 */
export async function backfillLeaveIndexStep(nowMs = Date.now(), limit = BACKFILL_ACCOUNTS_PER_RUN): Promise<boolean> {
  if (backfillDoneHere) return true;
  try {
    const state = (await redis<[string | null, string | null, string | null]>([
      "MGET", BACKFILL_DONE_KEY, BACKFILL_PENDING_KEY, BACKFILL_CURSOR_KEY,
    ]))?.result;
    if (!state) return false;
    if (state[0]) {
      backfillDoneHere = true;
      return true;
    }
    let pending: string[] = [];
    try {
      pending = state[1] ? (JSON.parse(state[1]) as string[]) : [];
    } catch {
      pending = [];
    }
    let cursor = state[2] ?? "0";
    let scannedEnd = false;
    if (!pending.length) {
      const res = await redis<[string, string[]]>(["SCAN", cursor, "MATCH", DATA_PREFIX + "*", "COUNT", 50]);
      const [next, keys] = res?.result ?? ["0", []];
      pending = [...new Set(keys ?? [])];
      cursor = String(next);
      scannedEnd = cursor === "0";
    } else {
      // The pending list was saved together with the cursor that follows its batch.
      scannedEnd = cursor === "0";
    }
    const batch = pending.slice(0, limit);
    const rest = pending.slice(limit);
    for (const key of batch) {
      const owner = key.slice(DATA_PREFIX.length).toLowerCase();
      // Already indexed by a save or an earlier chunk: do not read or parse the account.
      const indexed = (await redis<number>(["EXISTS", ownerKey(owner)]))?.result;
      if (indexed) continue;
      const raw = (await redis<string | null>(["GET", key]))?.result;
      if (!raw) continue;
      try {
        await reindexAccountDepartures(owner, JSON.parse(raw) as DataLike, nowMs, false);
      } catch {
        /* skip damaged data */
      }
    }
    if (rest.length) {
      await redisPipeline([["SET", BACKFILL_PENDING_KEY, JSON.stringify(rest)], ["SET", BACKFILL_CURSOR_KEY, cursor]]);
      return false;
    }
    if (scannedEnd) {
      await redisPipeline([["SET", BACKFILL_DONE_KEY, "1"], ["DEL", BACKFILL_PENDING_KEY], ["DEL", BACKFILL_CURSOR_KEY]]);
      backfillDoneHere = true;
      return true;
    }
    await redisPipeline([["DEL", BACKFILL_PENDING_KEY], ["SET", BACKFILL_CURSOR_KEY, cursor]]);
    return false;
  } catch {
    return false;
  }
}

/** Drop index members and their prepared copies. Never throws. */
export async function dropLeaveIndexMembers(members: string[]): Promise<void> {
  if (!members.length) return;
  try {
    const commands: (string | number)[][] = [["ZREM", LEAVE_INDEX_KEY, ...members]];
    for (const member of members) {
      commands.push(["DEL", "white-glove:time-to-leave:prepared:" + member]);
      try {
        const parts = JSON.parse(member) as unknown;
        if (Array.isArray(parts) && parts[0]) commands.push(["SREM", ownerKey(String(parts[0])), member]);
      } catch {
        /* damaged member */
      }
    }
    await redisPipeline(commands);
  } catch {
    /* next run tries again */
  }
}

export type DueIndexEntry = { ownerEmail: string; tripId: string; flightId: string; departureMs: number };

/** Flights departing after now and within the next `leadMs`, soonest first. */
export async function dueIndexEntries(nowMs: number, leadMs: number, limit = 20): Promise<DueIndexEntry[]> {
  // One round trip: read the flights leaving within the window, and drop
  // entries that departed over a day ago.
  const rows = await redisPipeline<unknown>([
    ["ZRANGEBYSCORE", LEAVE_INDEX_KEY, "(" + nowMs, nowMs + leadMs, "WITHSCORES", "LIMIT", 0, limit],
    ["ZREMRANGEBYSCORE", LEAVE_INDEX_KEY, "-inf", nowMs - KEEP_PAST_MS],
  ]);
  const flat = Array.isArray(rows?.[0]) ? (rows![0] as (string | number)[]) : [];
  const out: DueIndexEntry[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    try {
      const [ownerEmail, tripId, flightId] = JSON.parse(String(flat[i])) as [string, string, string];
      out.push({ ownerEmail, tripId, flightId, departureMs: Number(flat[i + 1]) });
    } catch {
      /* skip a damaged member */
    }
  }
  return out;
}
