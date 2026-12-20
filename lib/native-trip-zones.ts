/**
 * F-039: which clock each place on a trip is read in.
 *
 * WHERE A ZONE COMES FROM — and only from here:
 *   - an airport: data/airports.ts holds its coordinates; tz-lookup (already
 *     bundled for the zmanim and the calendar feed) turns them into an IANA zone.
 *   - a stay or an activity: the coordinates the planner saved on it, through
 *     the same tz-lookup call.
 * Nothing is geocoded from an address, nothing is taken from a city name, no
 * network, no paid lookup. An airport that is not in our table, or a stop with
 * no saved coordinates, simply has no zone, and every field built from that
 * zone is left off the payload.
 *
 * CPU: tz-lookup is a table walk (microseconds). Airport zones are memoized,
 * and one Intl formatter per zone is kept, so a trip of a few dozen items does
 * a few dozen cheap formats. Nothing here needs precomputing at save time.
 */

import { AIRPORTS } from "@/data/airports";
import { coordinatesToPoint } from "@/data/route-utils";
import { timeZoneAt } from "@/lib/place-lookup";

export type AirportRecord = { code: string; name: string; city: string; country: string; lat: number; lng: number };

let airportIndex: Map<string, AirportRecord> | null = null;

/** "JFK", "jfk" and "New York (JFK)" all find JFK. Anything else is not an airport we know. */
export function airportRecord(raw?: string): AirportRecord | null {
  const v = raw?.trim();
  if (!v) return null;
  if (!airportIndex) airportIndex = new Map(AIRPORTS.map((a) => [a.code.toUpperCase(), a]));
  const code = /\(([A-Za-z]{3})\)\s*$/.exec(v)?.[1] ?? (/^[A-Za-z]{3}$/.test(v) ? v : "");
  return code ? airportIndex.get(code.toUpperCase()) ?? null : null;
}

const airportZones = new Map<string, string | null>();

export function zoneForAirport(raw?: string): string | undefined {
  const airport = airportRecord(raw);
  if (!airport) return undefined;
  let zone = airportZones.get(airport.code);
  if (zone === undefined) {
    zone = timeZoneAt(airport.lat, airport.lng);
    airportZones.set(airport.code, zone);
  }
  return zone ?? undefined;
}

export function zoneForPoint(lat?: number, lng?: number): string | undefined {
  if (typeof lat !== "number" || typeof lng !== "number") return undefined;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return timeZoneAt(lat, lng) ?? undefined;
}

export function zoneForCoordinates(coordinates?: string): string | undefined {
  const point = coordinatesToPoint(coordinates);
  return point ? zoneForPoint(point.lat, point.lng) : undefined;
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

/** True when this runtime knows the zone, so a bad one is never sent. */
export function isKnownZone(zone?: string): zone is string {
  return Boolean(zone) && formatter(zone as string) !== null;
}

/** Minutes the zone is ahead of UTC at this instant (DST included). null for an unknown zone. */
export function utcOffsetMinutes(zone: string, utcMs: number): number | null {
  const f = formatter(zone);
  if (!f) return null;
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(utcMs))) if (part.type !== "literal") p[part.type] = Number(part.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

const WALL = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})$/;

/** The instant a wall-clock time in `zone` happens, as UTC ms. null when the date, clock or zone is unusable. */
export function wallToUtcMs(zone: string, day: string, clock: string): number | null {
  const d = WALL.exec(day);
  const t = CLOCK.exec(clock);
  if (!d || !t || !isKnownZone(zone)) return null;
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  if (!Number.isFinite(wall)) return null;
  const first = utcOffsetMinutes(zone, wall);
  if (first === null) return null;
  const guess = wall - first * 60000;
  const second = utcOffsetMinutes(zone, guess);
  if (second === null || second === first) return guess;
  // The offset changed between the guess and the answer (a DST edge): use the
  // offset that is in force at the corrected instant, if it holds together.
  const fixed = wall - second * 60000;
  return utcOffsetMinutes(zone, fixed) === second ? fixed : guess;
}

/** "2027-03-03T09:00:00+01:00" — the local wall time with the zone's UTC offset. */
export function localIso(zone: string | undefined, day: string, clock: string): string | undefined {
  if (!zone) return undefined;
  const ms = wallToUtcMs(zone, day, clock);
  if (ms === null) return undefined;
  const offset = utcOffsetMinutes(zone, ms);
  return offset === null ? undefined : `${day}T${clock}:00${formatOffset(offset)}`;
}

/** The local wall time and offset of an instant in a zone. */
export function localIsoAt(zone: string, utcMs: number): { day: string; clock: string; iso: string } | null {
  const offset = utcOffsetMinutes(zone, utcMs);
  if (offset === null) return null;
  const shifted = new Date(utcMs + offset * 60000).toISOString();
  const day = shifted.slice(0, 10);
  const clock = shifted.slice(11, 16);
  return { day, clock, iso: `${day}T${clock}:00${formatOffset(offset)}` };
}
