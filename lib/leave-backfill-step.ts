/**
 * One cheap backfill step for the departure index (Workers Free: 10 ms CPU).
 *
 * lib/time-to-leave-index.ts pulls in the account store and the time-zone
 * tables. Loading that on an idle cron run while the backfill is unfinished
 * cost about 15 ms. This step talks to Upstash itself and, for the one account
 * in the chunk, indexes published flights with a small airport-to-zone map
 * and Intl offsets, the same departure instant bookedDepartureMs computes.
 * It does not render prepared emails; a due run builds a missing copy.
 */

const LEAVE_INDEX_KEY = "white-glove:time-to-leave:index";
const BACKFILL_CURSOR_KEY = "white-glove:time-to-leave:backfill-cursor";
const BACKFILL_DONE_KEY = "white-glove:time-to-leave:backfill-done";
const BACKFILL_PENDING_KEY = "white-glove:time-to-leave:backfill-pending";
const DATA_PREFIX = "white-glove:account-data:";
const KEEP_PAST_MS = 24 * 3600_000;
export const BACKFILL_ACCOUNTS_PER_RUN = 1;

const ownerKey = (owner: string) => "white-glove:time-to-leave:index-owner:" + owner.toLowerCase();

const AIRPORT_ZONES: Record<string, string> = {"JFK":"America/New_York","EWR":"America/New_York","LGA":"America/New_York","BOS":"America/New_York","MIA":"America/New_York","FLL":"America/New_York","ORD":"America/Chicago","MDW":"America/Chicago","IAD":"America/New_York","BWI":"America/New_York","LAX":"America/Los_Angeles","SFO":"America/Los_Angeles","SEA":"America/Los_Angeles","ATL":"America/New_York","DTW":"America/Detroit","CLE":"America/New_York","YYZ":"America/Toronto","YUL":"America/Toronto","WAW":"Europe/Warsaw","KRK":"Europe/Warsaw","KTW":"Europe/Warsaw","RZE":"Europe/Warsaw","GDN":"Europe/Warsaw","WRO":"Europe/Warsaw","POZ":"Europe/Warsaw","LUZ":"Europe/Warsaw","KBP":"Europe/Kiev","IEV":"Europe/Kiev","LWO":"Europe/Kiev","ODS":"Europe/Kiev","DNK":"Europe/Kiev","HRK":"Europe/Kiev","BUD":"Europe/Budapest","DEB":"Europe/Budapest","BTS":"Europe/Bratislava","KSC":"Europe/Bratislava","TAT":"Europe/Bratislava","PRG":"Europe/Prague","BRQ":"Europe/Prague","OSR":"Europe/Prague","VNO":"Europe/Vilnius","KUN":"Europe/Vilnius","MSQ":"Europe/Minsk","VIE":"Europe/Vienna","SZG":"Europe/Vienna","GRZ":"Europe/Vienna","INN":"Europe/Vienna","OTP":"Europe/Bucharest","CLJ":"Europe/Bucharest","IAS":"Europe/Bucharest","SBZ":"Europe/Bucharest","TSR":"Europe/Bucharest","KIV":"Europe/Chisinau","FRA":"Europe/Berlin","MUC":"Europe/Berlin","BER":"Europe/Berlin","DUS":"Europe/Berlin","HAM":"Europe/Berlin","STR":"Europe/Berlin","CGN":"Europe/Berlin","AMS":"Europe/Amsterdam","BRU":"Europe/Brussels","ANR":"Europe/Brussels","CRL":"Europe/Brussels","ZRH":"Europe/Zurich","GVA":"Europe/Zurich","BSL":"Europe/Paris","LHR":"Europe/London","LGW":"Europe/London","STN":"Europe/London","LTN":"Europe/London","LCY":"Europe/London","MAN":"Europe/London","BHX":"Europe/London","CDG":"Europe/Paris","ORY":"Europe/Paris","NCE":"Europe/Paris","LYS":"Europe/Paris","MRS":"Europe/Paris","FCO":"Europe/Rome","MXP":"Europe/Rome","LIN":"Europe/Rome","VCE":"Europe/Rome","BLQ":"Europe/Rome","NAP":"Europe/Rome","MAD":"Europe/Madrid","BCN":"Europe/Madrid","AGP":"Europe/Madrid","LIS":"Europe/Lisbon","ATH":"Europe/Athens","SKG":"Europe/Athens","TLV":"Asia/Jerusalem","HFA":"Asia/Jerusalem","ETM":"Asia/Amman","IST":"Europe/Istanbul","SAW":"Europe/Istanbul","DXB":"Asia/Dubai","AUH":"Asia/Dubai","DOH":"Asia/Qatar"};

type FlightLike = { id?: string; from?: string; date?: string; departTime?: string; cancelled?: boolean };
type TripLike = { id?: string; itinerary?: { flights?: FlightLike[] }; travelerPublication?: { itinerary?: { flights?: FlightLike[] } } };
type DataLike = { trips?: TripLike[]; itinerary?: { flights?: FlightLike[] } };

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

const formatters = new Map<string, Intl.DateTimeFormat | null>();
function formatter(zone: string): Intl.DateTimeFormat | null {
  let f = formatters.get(zone);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat("en-US", {
        timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
      });
    } catch {
      f = null;
    }
    formatters.set(zone, f);
  }
  return f;
}

function utcOffsetMinutes(zone: string, utcMs: number): number | null {
  const f = formatter(zone);
  if (!f) return null;
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(utcMs))) if (part.type !== "literal") p[part.type] = Number(part.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

function wallToUtcMs(zone: string, day: string, clock: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!d || !t || !formatter(zone)) return null;
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  if (!Number.isFinite(wall)) return null;
  const first = utcOffsetMinutes(zone, wall);
  if (first === null) return null;
  const guess = wall - first * 60000;
  const second = utcOffsetMinutes(zone, guess);
  if (second === null || second === first) return guess;
  const fixed = wall - second * 60000;
  return utcOffsetMinutes(zone, fixed) === second ? fixed : guess;
}

function zoneForAirport(raw?: string): string | undefined {
  const v = raw?.trim();
  if (!v) return undefined;
  const code = /\(([A-Za-z]{3})\)\s*$/.exec(v)?.[1] ?? (/^[A-Za-z]{3}$/.test(v) ? v : "");
  return code ? AIRPORT_ZONES[code.toUpperCase()] : undefined;
}

function departureMs(flight: FlightLike): number | null {
  if (!flight.departTime || !/^\d{2}:\d{2}$/.test(flight.departTime) || !/^\d{4}-\d{2}-\d{2}$/.test(flight.date ?? "")) return null;
  const zone = zoneForAirport(flight.from);
  if (!zone) return null;
  return wallToUtcMs(zone, flight.date as string, flight.departTime);
}

function entriesFor(owner: string, data: DataLike | null | undefined, nowMs: number): { member: string; departureMs: number }[] {
  const out: { member: string; departureMs: number }[] = [];
  const trips: TripLike[] = data?.trips?.length ? data.trips : data?.itinerary ? [{ id: "legacy", itinerary: data.itinerary }] : [];
  for (const trip of trips) {
    const flights = trip.travelerPublication?.itinerary?.flights;
    if (!flights) continue;
    for (const flight of flights) {
      if (flight.cancelled === true || !flight.id || !trip.id) continue;
      const dep = departureMs(flight);
      if (dep === null || dep < nowMs - KEEP_PAST_MS) continue;
      out.push({ member: JSON.stringify([owner.toLowerCase(), trip.id, flight.id]), departureMs: dep });
    }
  }
  return out;
}

async function indexOne(key: string, nowMs: number): Promise<void> {
  const owner = key.slice(DATA_PREFIX.length).toLowerCase();
  const indexed = (await pipeline([["EXISTS", ownerKey(owner)]]))?.[0];
  if (Number(indexed) > 0) return;
  const raw = (await pipeline([["GET", key]]))?.[0];
  if (typeof raw !== "string" || !raw) return;
  let data: DataLike;
  try { data = JSON.parse(raw) as DataLike; } catch { return; }
  const entries = entriesFor(owner, data, nowMs);
  if (!entries.length) return;
  await pipeline([
    ["ZADD", LEAVE_INDEX_KEY, ...entries.flatMap((e) => [e.departureMs, e.member])],
    ["SADD", ownerKey(owner), ...entries.map((e) => e.member)],
  ]);
}

let backfillDoneHere = false;

/** Index at most one account. Returns true once the scan is complete. */
export async function backfillLeaveIndexStep(nowMs = Date.now(), limit = BACKFILL_ACCOUNTS_PER_RUN): Promise<boolean> {
  if (backfillDoneHere) return true;
  try {
    const state = await pipeline([["MGET", BACKFILL_DONE_KEY, BACKFILL_PENDING_KEY, BACKFILL_CURSOR_KEY]]);
    const row = state?.[0];
    if (!Array.isArray(row)) return false;
    if (row[0]) {
      backfillDoneHere = true;
      return true;
    }
    let pending: string[] = [];
    try { pending = row[1] ? (JSON.parse(String(row[1])) as string[]) : []; } catch { pending = []; }
    let cursor = row[2] ? String(row[2]) : "0";
    let scannedEnd = false;
    if (!pending.length) {
      const res = (await pipeline([["SCAN", cursor, "MATCH", DATA_PREFIX + "*", "COUNT", 50]]))?.[0];
      const pair = Array.isArray(res) ? res : ["0", []];
      pending = [...new Set((Array.isArray(pair[1]) ? pair[1] : []).map(String))];
      cursor = String(pair[0] ?? "0");
      scannedEnd = cursor === "0";
    } else {
      scannedEnd = cursor === "0";
    }
    const batch = pending.slice(0, limit);
    const rest = pending.slice(limit);
    for (const key of batch) await indexOne(key, nowMs);
    if (rest.length) {
      await pipeline([["SET", BACKFILL_PENDING_KEY, JSON.stringify(rest)], ["SET", BACKFILL_CURSOR_KEY, cursor]]);
      return false;
    }
    if (scannedEnd) {
      await pipeline([["SET", BACKFILL_DONE_KEY, "1"], ["DEL", BACKFILL_PENDING_KEY], ["DEL", BACKFILL_CURSOR_KEY]]);
      backfillDoneHere = true;
      return true;
    }
    await pipeline([["DEL", BACKFILL_PENDING_KEY], ["SET", BACKFILL_CURSOR_KEY, cursor]]);
    return false;
  } catch {
    return false;
  }
}
