import { activitySchedule, airportReminder, flightSchedule, staySchedule } from "@/lib/schedule-times";
/**
 * F-035 / F-039: per-item zones, per-day place + zone + tonight's stay +
 * tomorrow hint, and the trip's next item.
 *
 * PURE AND CHEAP, and NOTHING IS INVENTED (see lib/native-trip-zones.ts for
 * where a zone may come from). Every field is left off when its inputs are not
 * all held. The one clock here is `now`, passed in so tests can pin it.
 */

import { AIRPORTS } from "@/data/airports";
import { coordinatesToPoint } from "@/data/route-utils";
import { eachDate, type Itinerary } from "@/data/itinerary";
import {
  airportRecord,
  isKnownZone,
  localIso,
  localIsoAt,
  utcOffsetMinutes,
  wallToUtcMs,
  zoneForAirport,
  zoneForPoint,
} from "@/lib/native-trip-zones";
import type {
  NativeDay,
  NativeItem,
  NativeNextItem,
  NativeTimeZoneChange,
  NativeTomorrowPreview,
  NativeTonightStay,
} from "@/types/native-api";

const MAX_DAYS = 60;
/** An address word that names an airport city only counts when the stop is this close to that airport. */
const CITY_MATCH_KM = 150;

const omit = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as Array<keyof T>) if (o[k] === undefined) delete o[k];
  return o;
};
const clean = (v?: string, max = 300) => {
  const s = v?.trim();
  return s ? s.slice(0, max) : undefined;
};
const nextDate = (day: string) => new Date(Date.parse(day + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
const minutesOf = (clock?: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(clock?.trim() ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};

/* ───────────── items ───────────── */

/** Adds timeZone / endTimeZone / startLocal / endLocal to each item that has the inputs. */
export function withItemZones(items: NativeItem[]): NativeItem[] {
  return items.map((item) => {
    const timeZone = item.kind === "flight" ? zoneForAirport(item.from) : zoneForPoint(item.lat, item.lng);
    const endTimeZone = item.kind === "flight" ? zoneForAirport(item.to) : undefined;
    const startLocal = item.startTime ? localIso(timeZone, item.date, item.startTime) : undefined;
    let endLocal: string | undefined;
    if (item.kind === "flight" && item.endTime) endLocal = localIso(endTimeZone, item.endDate ?? item.date, item.endTime);
    if (item.kind === "activity" && timeZone && item.endTime && item.endTime !== item.startTime) {
      // An explicit end time wins over start + duration. An end at or before the start is the next day (past midnight).
      const endDay = item.startTime && item.endTime < item.startTime ? nextDate(item.date) : item.date;
      endLocal = localIso(timeZone, endDay, item.endTime);
    } else if (item.kind === "activity" && startLocal && timeZone && item.startTime && item.durationMins) {
      const start = wallToUtcMs(timeZone, item.date, item.startTime);
      endLocal = start === null ? undefined : localIsoAt(timeZone, start + item.durationMins * 60000)?.iso;
    }
    const schedule = item.kind === "activity"
      ? activitySchedule({ startTime: item.startTime })
      : null;
    const stay = item.kind === "stay" ? staySchedule({ name: item.title, checkInTime: item.checkInTime ?? null }) : null;
    const flight = item.kind === "flight"
      ? flightSchedule({ date: item.date, departTime: item.startTime, arriveTime: item.endTime, arriveDate: item.endDate }, { from: timeZone, to: endTimeZone })
      : null;
    const reminder = item.kind === "flight" && item.startTime
      ? airportReminder({ departureDate: item.date, departureTime: item.startTime })
      : null;
    return omit({
      ...item,
      timeZone,
      endTimeZone,
      startLocal,
      endLocal,
      ...(schedule?.scheduledStart ? { scheduledStart: schedule.scheduledStart } : {}),
      ...(schedule?.estimatedArrival ? { estimatedArrival: schedule.estimatedArrival } : {}),
      ...(schedule?.travelMinutes ? { travelMinutes: schedule.travelMinutes } : {}),
      ...(schedule?.isEstimate ? { isEstimate: true } : {}),
      ...(schedule?.conflict ? { conflict: schedule.conflict } : {}),
      ...(stay && stay.checkInTime ? { checkInTime: stay.checkInTime } : {}),
      ...(flight ? { start: Object.fromEntries(Object.entries(flight.start).filter(([, value]) => value !== null && value !== undefined)) as typeof flight.start, ...(flight.end ? { end: Object.fromEntries(Object.entries(flight.end).filter(([, value]) => value !== null && value !== undefined)) as typeof flight.end } : {}) } : {}),
      ...(reminder ? { airportReminder: Object.fromEntries(Object.entries(reminder).filter(([, value]) => value !== null && value !== undefined)) as typeof reminder } : {}),
    });
  });
}

/* ───────────── city of a day ───────────── */

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();

type CityHit = { city: string; country: string; lat: number; lng: number };
let cityIndex: Map<string, CityHit | null> | null = null;

function cities() {
  if (cityIndex) return cityIndex;
  cityIndex = new Map();
  for (const a of AIRPORTS) {
    const key = norm(a.city);
    if (!key) continue;
    const prev = cityIndex.get(key);
    // Two airports in one city share it; the same name in two countries is ambiguous, so it is dropped.
    if (prev === undefined) cityIndex.set(key, { city: a.city, country: a.country, lat: a.lat, lng: a.lng });
    else if (prev && prev.country !== a.country) cityIndex.set(key, null);
  }
  return cityIndex;
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A comma-separated piece of the address that IS a city in our airport table
 * ("Via Finta 1, 00184 Rome, Italy" → Rome). The whole piece must match, digits
 * ignored, so "Rome St" is not Rome. When the stop has coordinates the airport
 * must be within CITY_MATCH_KM of them, so "Rome, GA" is not Rome, Italy.
 */
export function cityFromAddress(address?: string, point?: { lat: number; lng: number } | null): { city: string; country: string } | undefined {
  const text = address?.trim();
  if (!text) return undefined;
  const index = cities();
  for (const piece of text.split(",")) {
    const hit = index.get(norm(piece));
    if (!hit) continue;
    if (point && km(point, hit) > CITY_MATCH_KM) continue;
    return { city: hit.city, country: hit.country };
  }
  return undefined;
}

/* ───────────── a day's events ───────────── */

type Event = { time?: number; zone?: string; city?: string; country?: string };

/** The value of the last event that has one. Omitted when two different values meet and their order is not known. */
function lastValue(events: Event[], pick: (e: Event) => string | undefined): Event | undefined {
  const have = events.filter((e) => pick(e) !== undefined);
  if (!have.length) return undefined;
  if (new Set(have.map(pick)).size === 1) return have[have.length - 1];
  if (have.some((e) => e.time === undefined)) return undefined;
  const ordered = [...have].sort((a, b) => a.time! - b.time!);
  const last = ordered[ordered.length - 1];
  const before = ordered[ordered.length - 2];
  if (before.time === last.time && pick(before) !== pick(last)) return undefined;
  return last;
}

function eventsFor(day: string, itin: Itinerary, items: NativeItem[], tonight?: NativeItem): Event[] {
  const events: Event[] = [];
  const activityCountry = new Map((itin.activities ?? []).map((a) => [a.id, clean(a.country, 80)]));
  for (const item of items) {
    if (item.kind === "flight") {
      if (item.date === day) {
        const a = airportRecord(item.from);
        events.push({ time: minutesOf(item.startTime), zone: item.timeZone, city: a?.city, country: a?.country });
      }
      if ((item.endDate ?? item.date) === day) {
        const a = airportRecord(item.to);
        events.push({ time: minutesOf(item.endTime), zone: item.endTimeZone, city: a?.city, country: a?.country });
      }
    } else if (item.kind === "activity" && item.date === day) {
      const point = typeof item.lat === "number" && typeof item.lng === "number" ? { lat: item.lat, lng: item.lng } : null;
      const hit = cityFromAddress(item.address, point);
      events.push({ time: minutesOf(item.startTime), zone: item.timeZone, city: hit?.city, country: hit?.country ?? activityCountry.get(item.id) });
    }
  }
  if (tonight) {
    const point = typeof tonight.lat === "number" && typeof tonight.lng === "number" ? { lat: tonight.lat, lng: tonight.lng } : null;
    const hit = cityFromAddress(tonight.address, point);
    events.push({ time: 24 * 60, zone: tonight.timeZone, city: hit?.city, country: hit?.country });
  }
  return events;
}

/* ───────────── tonight's stay, tomorrow ───────────── */

const gmaps = (query: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

function tonightStayFor(day: string, itin: Itinerary, items: NativeItem[]): { stay: NativeTonightStay; item: NativeItem } | undefined {
  const covering = (itin.lodging ?? [])
    .filter((l) => l.type !== "overnight-transit" && l.name?.trim() && l.checkIn && l.checkOut && l.checkIn <= day && day < l.checkOut)
    .sort((a, b) => (a.checkIn < b.checkIn ? 1 : a.checkIn > b.checkIn ? -1 : a.id < b.id ? -1 : 1));
  const l = covering[0];
  if (!l) return undefined;
  const item = items.find((i) => i.id === l.id && i.kind === "stay");
  if (!item) return undefined;
  const point = coordinatesToPoint(l.coordinates);
  const lat = item.lat;
  const lng = item.lng;
  const address = clean(l.address);
  const query = typeof lat === "number" && typeof lng === "number" && point ? `${lat},${lng}` : address ? `${l.name.trim()}, ${address}` : undefined;
  const stay = omit<NativeTonightStay>({
    itemId: l.id,
    name: item.title,
    address,
    checkIn: l.checkIn,
    checkOut: l.checkOut,
    confirmation: clean(l.confirmation, 40),
    phone: clean(l.phone, 40),
    mapUrl: query ? gmaps(query) : undefined,
    lat,
    lng,
    timeZone: item.timeZone,
  });
  return { stay, item };
}

function tomorrowPreviewFor(nextDay: string, items: NativeItem[]): NativeTomorrowPreview | undefined {
  const first = items.find((i) => i.kind !== "stay" && i.date === nextDay);
  if (!first) return undefined;
  return omit<NativeTomorrowPreview>({
    itemId: first.id,
    kind: first.kind,
    title: first.title,
    startTime: first.startTime,
    startLocal: first.startLocal,
    timeZone: first.timeZone,
  });
}

/* ───────────── days ───────────── */

export function buildDays(itin: Itinerary, items: NativeItem[]): NativeDay[] | undefined {
  const dates = eachDate(itin.startDate, itin.endDate).slice(0, MAX_DAYS);
  const days: NativeDay[] = [];
  let previousZone: string | undefined;
  dates.forEach((date, index) => {
    const tonight = tonightStayFor(date, itin, items);
    const events = eventsFor(date, itin, items, tonight?.item);
    const zoneEvent = lastValue(events, (e) => e.zone);
    const cityEvent = lastValue(events, (e) => e.city);
    const timeZone = zoneEvent?.zone;
    const city = cityEvent?.city;
    let country = cityEvent?.country;
    if (!city) country = lastValue(events, (e) => e.country)?.country;

    let timeZoneChange: NativeTimeZoneChange | undefined;
    if (timeZone && previousZone && timeZone !== previousZone && isKnownZone(timeZone) && isKnownZone(previousZone)) {
      const noon = wallToUtcMs("UTC", date, "12:00");
      const a = noon === null ? null : utcOffsetMinutes(previousZone, noon);
      const b = noon === null ? null : utcOffsetMinutes(timeZone, noon);
      if (a !== null && b !== null && a !== b) {
        const landing = items.filter((i) => i.kind === "flight" && (i.endDate ?? i.date) === date && i.endTimeZone === timeZone && i.timeZone === previousZone);
        timeZoneChange = omit({ from: previousZone, to: timeZone, offsetChangeMinutes: b - a, itemId: landing.length === 1 ? landing[0].id : undefined });
      }
    }
    previousZone = timeZone;

    const nextDay = index + 1 < dates.length ? dates[index + 1] : undefined;
    const day = omit<NativeDay>({
      date,
      city,
      country,
      timeZone,
      timeZoneChange,
      tonightStay: tonight?.stay,
      tomorrowPreview: nextDay ? tomorrowPreviewFor(nextDay, items) : undefined,
    });
    if (Object.keys(day).length > 1) days.push(day);
  });
  return days.length ? days : undefined;
}

/* ───────────── next item ───────────── */

/** Earliest and latest instant a wall time could be, in any zone on Earth (UTC-12 … UTC+14). */
const WIDEST = { earliest: -14 * 3600_000, latest: 12 * 3600_000 };

export function buildNextItem(items: NativeItem[], now: Date, deepLink: string): NativeNextItem | undefined {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return undefined;
  let best: { item: NativeItem; at: number } | undefined;
  const unplaced: Array<{ earliest: number; latest: number }> = [];
  for (const item of items) {
    if (item.kind === "stay" || !item.startTime) continue;
    const at = item.startLocal && item.timeZone ? wallToUtcMs(item.timeZone, item.date, item.startTime) : null;
    if (at === null) {
      const wall = wallToUtcMs("UTC", item.date, item.startTime);
      if (wall !== null) unplaced.push({ earliest: wall + WIDEST.earliest, latest: wall + WIDEST.latest });
      continue;
    }
    if (at >= nowMs && (!best || at < best.at)) best = { item, at };
  }
  if (!best) return undefined;
  // A timed item with no known zone that could still be before the chosen one:
  // we cannot say which is next, so we say nothing.
  if (unplaced.some((u) => u.latest >= nowMs && u.earliest < best!.at)) return undefined;
  const { item } = best;
  return omit<NativeNextItem>({
    id: item.id,
    kind: item.kind as "flight" | "activity",
    title: item.title,
    startLocal: item.startLocal!,
    timeZone: item.timeZone!,
    endLocal: item.endLocal,
    endTimeZone: item.kind === "flight" ? item.endTimeZone : undefined,
    address: item.address,
    lat: item.lat,
    lng: item.lng,
    from: item.from,
    to: item.to,
    deepLink,
  });
}
