/**
 * F-011 bookingFacts, F-012 checkIn, F-023 quickLinks, F-014 support — each
 * built ONLY from what the trip already holds plus the small official-link
 * table in data/airline-links.ts. A block with nothing real in it is left
 * undefined so the payload omits it (see types/native-api.ts).
 */

import { airlineFor } from "@/data/airline-links";
import type { Itinerary } from "@/data/itinerary";
import { airportPoint } from "@/lib/native-trip-map";
import { timeZoneAt } from "@/lib/place-lookup";
import type {
  NativeBookingFact,
  NativeCheckIn,
  NativeFlightCheckIn,
  NativeQuickLink,
  NativeQuickLinkKind,
  NativeStayCheckIn,
  NativeSupport,
} from "@/types/native-api";

const clean = (v?: string, max = 80) => {
  const s = v?.trim();
  return s ? s.slice(0, max) : undefined;
};
const omitUndefined = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as Array<keyof T>) if (o[k] === undefined) delete o[k];
  return o;
};
const nonEmpty = <T>(list: T[]) => (list.length ? list : undefined);

/** "2027-03-01" + "17:30" − 24 h → "2027-02-28T17:30", all in the airport's own clock. */
export function localMinusHours(day: string, clock: string, hours: number): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!d || !t) return null;
  const ms = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]) - hours * 3600_000;
  return new Date(ms).toISOString().slice(0, 16);
}

export function buildBookingFacts(itin: Itinerary): NativeBookingFact[] | undefined {
  const out: NativeBookingFact[] = [];
  for (const f of itin.flights ?? []) {
    const confirmation = clean(f.confirmation, 40);
    if (!confirmation && !f.bookedOnSite) continue;
    const airline = airlineFor(f);
    out.push(omitUndefined({
      itemId: f.id,
      kind: "flight" as const,
      title: [clean(f.airline), clean(f.flightNo, 12)].filter(Boolean).join(" ") || `${f.from.toUpperCase()} → ${f.to.toUpperCase()}`,
      confirmation,
      provider: airline?.name ?? clean(f.airline),
      bookedOnSite: f.bookedOnSite ? true : undefined,
    }));
  }
  for (const l of itin.lodging ?? []) {
    const confirmation = clean(l.confirmation, 40);
    if ((!confirmation && !l.bookedOnSite) || !l.name?.trim()) continue;
    out.push(omitUndefined({
      itemId: l.id,
      kind: "stay" as const,
      title: l.name.trim().slice(0, 200),
      confirmation,
      provider: l.name.trim().slice(0, 200),
      bookedOnSite: l.bookedOnSite ? true : undefined,
    }));
  }
  return nonEmpty(out);
}

export function buildCheckIn(itin: Itinerary): NativeCheckIn | undefined {
  const flights: NativeFlightCheckIn[] = [];
  for (const f of itin.flights ?? []) {
    const airline = airlineFor(f);
    if (!airline || (!airline.checkIn && !airline.checkInOpensHoursBefore)) continue;
    const hours = airline.checkInOpensHoursBefore;
    const opensAtLocal = hours && f.departTime ? localMinusHours(f.date, f.departTime, hours) ?? undefined : undefined;
    const airport = opensAtLocal ? airportPoint(f.from) : null;
    flights.push(omitUndefined({
      itemId: f.id,
      airline: airline.name,
      airlineCode: airline.code,
      url: airline.checkIn,
      opensHoursBefore: hours,
      opensAtLocal,
      opensAtTimeZone: airport ? timeZoneAt(airport.lat, airport.lng) ?? undefined : undefined,
      confirmation: clean(f.confirmation, 40),
    }));
  }
  const stays: NativeStayCheckIn[] = [];
  for (const l of itin.lodging ?? []) {
    if (l.type === "overnight-transit" || !l.name?.trim() || !l.checkIn || !l.checkOut) continue;
    stays.push(omitUndefined({ itemId: l.id, name: l.name.trim().slice(0, 200), date: l.checkIn, checkOutDate: l.checkOut, confirmation: clean(l.confirmation, 40) }));
  }
  if (!flights.length && !stays.length) return undefined;
  return omitUndefined({ flights: nonEmpty(flights), stays: nonEmpty(stays) });
}

export function buildQuickLinks(itin: Itinerary): NativeQuickLink[] | undefined {
  const byKey = new Map<string, NativeQuickLink>();
  for (const f of itin.flights ?? []) {
    const airline = airlineFor(f);
    if (!airline) continue;
    const links: Array<[NativeQuickLinkKind, string, string | undefined]> = [
      ["check-in", "Online check-in", airline.checkIn],
      ["baggage", "Baggage rules and fees", airline.baggage],
      ["manage-booking", "Manage your booking", airline.manageBooking],
      ["help", "Help and contact", airline.help],
    ];
    const any = links.some(([, , url]) => url);
    if (!any) links.push(["website", `${airline.name} website`, airline.website]);
    for (const [kind, label, url] of links) {
      if (!url) continue;
      const key = `${airline.code}:${kind}`;
      const existing = byKey.get(key);
      if (existing) existing.itemIds.push(f.id);
      else byKey.set(key, { airlineCode: airline.code, airline: airline.name, kind, label, url, itemIds: [f.id] });
    }
  }
  return nonEmpty([...byKey.values()]);
}

export function buildSupport(itin: Itinerary): NativeSupport[] | undefined {
  const out: NativeSupport[] = [];
  for (const f of itin.flights ?? []) {
    const airline = airlineFor(f);
    if (!airline) continue;
    out.push(omitUndefined({ itemId: f.id, kind: "flight" as const, handledBy: "airline" as const, name: airline.name, url: airline.help ?? airline.website, reference: clean(f.confirmation, 40) }));
  }
  for (const l of itin.lodging ?? []) {
    const phone = clean(l.phone, 40);
    const reference = clean(l.confirmation, 40);
    if (!l.name?.trim() || (!phone && !reference)) continue;
    out.push(omitUndefined({ itemId: l.id, kind: "stay" as const, handledBy: "property" as const, name: l.name.trim().slice(0, 200), phone, reference }));
  }
  for (const a of itin.activities ?? []) {
    const phone = clean(a.phone, 40);
    if (!a.name?.trim() || !phone) continue;
    out.push({ itemId: a.id, kind: "activity", handledBy: "venue", name: a.name.trim().slice(0, 200), phone });
  }
  return nonEmpty(out);
}
