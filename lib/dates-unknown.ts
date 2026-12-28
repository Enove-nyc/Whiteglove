import type { Itinerary } from "@/data/itinerary";

export const UNKNOWN_START = "2000-01-01";

function addDays(iso: string, days: number): string {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dayDiff(from: string, to: string): number {
  const a = Date.parse(from + "T00:00:00Z");
  const b = Date.parse(to + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function startDatesUnknown(itin: Itinerary, title?: string): Itinerary {
  return {
    ...itin,
    title: title?.trim() || itin.title,
    datesUnknown: true,
    startDate: UNKNOWN_START,
    endDate: UNKNOWN_START,
  };
}

export function addUnknownDay(itin: Itinerary): Itinerary {
  if (!itin.datesUnknown) return itin;
  return { ...itin, endDate: addDays(itin.endDate || UNKNOWN_START, 1) };
}

function shift(date: string | undefined, offset: number): string {
  if (!date) return date ?? "";
  return addDays(date, offset);
}

export function applyKnownDates(itin: Itinerary, startDate: string, endDate: string): Itinerary {
  if (!itin.datesUnknown || !startDate) return { ...itin, startDate, endDate };
  const offset = dayDiff(itin.startDate || UNKNOWN_START, startDate);
  const span = Math.max(0, dayDiff(itin.startDate || UNKNOWN_START, itin.endDate || itin.startDate || UNKNOWN_START));
  const resolvedEnd = endDate && endDate >= startDate ? endDate : addDays(startDate, span);
  return {
    ...itin,
    datesUnknown: false,
    startDate,
    endDate: resolvedEnd,
    activities: itin.activities.map((item) => ({ ...item, date: item.date ? shift(item.date, offset) : item.date })),
    flights: itin.flights.map((item) => ({
      ...item,
      date: item.date ? shift(item.date, offset) : item.date,
      arriveDate: item.arriveDate ? shift(item.arriveDate, offset) : item.arriveDate,
    })),
    lodging: itin.lodging.map((item) => ({
      ...item,
      checkIn: item.checkIn ? shift(item.checkIn, offset) : item.checkIn,
      checkOut: item.checkOut ? shift(item.checkOut, offset) : item.checkOut,
    })),
  };
}
