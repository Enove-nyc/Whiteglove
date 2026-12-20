/**
 * F-032 / F-033: the trip's pins, day by day, and Google Maps route links.
 *
 * ONLY COORDINATES WE ALREADY HOLD. A stay or activity is pinned when the
 * planner saved coordinates for it; an airport when it is in our own airport
 * table (data/airports.ts). Nothing is geocoded — no paid lookup, no guess
 * from an address — and a day with no located stops simply has no pins.
 *
 * ROUTE LINKS ARE THE FREE GOOGLE MAPS URL SCHEME (no key, no quota):
 * https://www.google.com/maps/dir/?api=1&origin=…&destination=…&waypoints=…
 * A link holds a start point plus at most 9 more stops (Google's documented
 * waypoint limit); a longer day is split into several links, each starting
 * where the last ended. A day is also split at a flight, so no link ever asks
 * for driving directions across an ocean.
 *
 * A day's route starts where the traveler woke up (the stay covering the
 * night before) and ends where they sleep (the stay covering tonight).
 */

import { AIRPORTS } from "@/data/airports";
import { coordinatesToPoint } from "@/data/route-utils";
import { eachDate, type Itinerary } from "@/data/itinerary";
import type { NativeMap, NativeMapStop, NativeMapStopKind, NativeRouteLink } from "@/types/native-api";

/** Start point + 9 stops, per Google Maps URLs. */
export const STOPS_PER_LINK = 10;
const MAX_STOPS_PER_DAY = 40;
const MAX_DAYS = 60;

let airportIndex: Map<string, { lat: number; lng: number; name: string }> | null = null;
export function airportPoint(code?: string) {
  if (!code) return null;
  if (!airportIndex) airportIndex = new Map(AIRPORTS.map((a) => [a.code.toUpperCase(), { lat: a.lat, lng: a.lng, name: a.name }]));
  return airportIndex.get(code.trim().toUpperCase()) ?? null;
}

const minutes = (clock?: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(clock?.trim() ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const validPoint = <P extends { lat: number; lng: number }>(p: P | null): P | null =>
  p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? p : null;

type Visit = { itemId: string; name: string; lat: number; lng: number; kind: NativeMapStopKind; at: number; seq: number; idSuffix: string; breakAfter?: boolean };

const fixed = (n: number) => Number(n.toFixed(6));

export function routeLinkUrl(points: Array<{ lat: number; lng: number }>): string {
  const loc = (p: { lat: number; lng: number }) => `${fixed(p.lat)},${fixed(p.lng)}`;
  const params = new URLSearchParams({ api: "1", origin: loc(points[0]), destination: loc(points[points.length - 1]) });
  if (points.length > 2) params.set("waypoints", points.slice(1, -1).map(loc).join("|"));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function visitsForDay(itin: Itinerary, day: string): Visit[] {
  const visits: Visit[] = [];
  let seq = 0;
  const push = (v: Omit<Visit, "seq">) => visits.push({ ...v, seq: seq++ });

  for (const l of itin.lodging ?? []) {
    const p = validPoint(coordinatesToPoint(l.coordinates));
    if (!p || !l.checkIn || !l.checkOut) continue;
    const name = l.name?.trim() || "Where you stay";
    // Woke up here: the night before was covered.
    if (l.checkIn < day && day <= l.checkOut) push({ itemId: l.id, name, ...p, kind: "stay", at: -1, idSuffix: "" });
    // Sleeping here tonight.
    if (l.checkIn <= day && day < l.checkOut) push({ itemId: l.id, name, ...p, kind: "stay", at: 24 * 60 + 1, idSuffix: "" });
  }
  for (const a of itin.activities ?? []) {
    if (a.date !== day) continue;
    const p = validPoint(coordinatesToPoint(a.coordinates));
    if (!p || !a.name?.trim()) continue;
    const at = minutes(a.startTime) ?? 12 * 60 + Math.min(Math.max(a.order ?? 0, 0), 500) / 1000;
    push({ itemId: a.id, name: a.name.trim(), ...p, kind: "activity", at, idSuffix: "" });
  }
  for (const f of itin.flights ?? []) {
    const arriveDay = f.arriveDate || f.date;
    if (f.date === day) {
      const p = validPoint(airportPoint(f.from));
      const dep = minutes(f.departTime) ?? 10 * 60;
      if (p) push({ itemId: f.id, name: `${p.name} (${f.from.toUpperCase()})`, lat: p.lat, lng: p.lng, kind: "airport", at: dep, idSuffix: ":dep", breakAfter: true });
      else visits.push({ itemId: f.id, name: "", lat: NaN, lng: NaN, kind: "airport", at: dep, seq: seq++, idSuffix: ":gap", breakAfter: true });
    }
    if (arriveDay === day) {
      const p = validPoint(airportPoint(f.to));
      const arr = minutes(f.arriveTime) ?? (f.date === day ? (minutes(f.departTime) ?? 10 * 60) + 1 : 9 * 60);
      if (p) push({ itemId: f.id, name: `${p.name} (${f.to.toUpperCase()})`, lat: p.lat, lng: p.lng, kind: "airport", at: arr, idSuffix: ":arr" });
    }
  }
  return visits.sort((x, y) => x.at - y.at || x.seq - y.seq).slice(0, MAX_STOPS_PER_DAY);
}

export function buildTripMap(itin: Itinerary): NativeMap | undefined {
  const stops: NativeMapStop[] = [];
  const routeLinks: NativeRouteLink[] = [];
  for (const day of eachDate(itin.startDate, itin.endDate).slice(0, MAX_DAYS)) {
    const visits = visitsForDay(itin, day);
    const idFor = (v: Visit) => `${v.itemId}@${day}${v.idSuffix}`;
    const seen = new Set<string>();
    for (const v of visits) {
      if (v.idSuffix === ":gap") continue;
      const id = idFor(v);
      if (seen.has(id)) continue;
      seen.add(id);
      stops.push({ id, itemId: v.itemId, name: v.name, lat: v.lat, lng: v.lng, day, order: seen.size - 1, kind: v.kind });
    }

    // Split the day at each flight, collapse back-to-back repeats of one spot.
    const segments: Visit[][] = [[]];
    for (const v of visits) {
      const seg = segments[segments.length - 1];
      if (v.idSuffix !== ":gap") {
        const last = seg[seg.length - 1];
        if (!last || last.lat !== v.lat || last.lng !== v.lng) seg.push(v);
      }
      if (v.breakAfter) segments.push([]);
    }
    let part = 0;
    for (const seg of segments) {
      if (seg.length < 2) continue;
      for (let start = 0; start < seg.length - 1; start += STOPS_PER_LINK - 1) {
        const chunk = seg.slice(start, start + STOPS_PER_LINK);
        if (chunk.length < 2) break;
        routeLinks.push({ day, url: routeLinkUrl(chunk), part: ++part, stopIds: chunk.map(idFor) });
      }
    }
  }
  if (!stops.length) return undefined;
  return routeLinks.length ? { stops, routeLinks } : { stops };
}
