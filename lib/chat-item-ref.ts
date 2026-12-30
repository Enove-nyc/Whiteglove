import type { Itinerary } from "@/data/itinerary";

export type ChatItemRef = {
  itemId: string;
  day: number;
  title: string;
  time: string | null;
};

function dayNumber(startDate: string | undefined, date: string | undefined): number {
  if (!startDate || !date) return 1;
  const start = Date.parse(startDate + "T00:00:00Z");
  const day = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(start) || !Number.isFinite(day)) return 1;
  return Math.max(1, Math.round((day - start) / 86400000) + 1);
}

function clock(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  return match[1].padStart(2, "0") + ":" + match[2];
}

/** Snapshot of a stop on this trip, or null when the id is not on the trip. */
export function snapshotItemRef(itin: Itinerary | undefined, itemId: string): ChatItemRef | null {
  if (!itin || !itemId) return null;
  const activity = itin.activities?.find((row) => row.id === itemId);
  if (activity) {
    return {
      itemId,
      day: dayNumber(itin.startDate, activity.date),
      title: activity.name?.trim() || "A stop",
      time: clock(activity.startTime),
    };
  }
  const stay = itin.lodging?.find((row) => row.id === itemId);
  if (stay) {
    return {
      itemId,
      day: dayNumber(itin.startDate, stay.checkIn),
      title: stay.name?.trim() || "A place to stay",
      time: clock(stay.checkInTime),
    };
  }
  const flight = itin.flights?.find((row) => row.id === itemId);
  if (flight) {
    const route = [flight.from, flight.to].filter(Boolean).join(" → ");
    return {
      itemId,
      day: dayNumber(itin.startDate, flight.date),
      title: flight.flightNo?.trim() || route || "A flight",
      time: clock(flight.departTime),
    };
  }
  return null;
}

export function readItemRef(value: unknown): ChatItemRef | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.itemId !== "string" || !row.itemId.trim()) return null;
  const day = typeof row.day === "number" && Number.isFinite(row.day) ? Math.max(1, Math.floor(row.day)) : 1;
  const title = typeof row.title === "string" ? row.title : "";
  const time = row.time === null || typeof row.time === "string" ? row.time : null;
  return { itemId: row.itemId.trim().slice(0, 80), day, title: title.slice(0, 160), time: typeof time === "string" ? clock(time) : null };
}

export async function itemRefForShare(ownerEmail: string, chatKey: string, raw: unknown) {
  if (!raw || typeof raw !== "object") return undefined;
  const itemId = typeof (raw as { itemId?: unknown }).itemId === "string" ? (raw as { itemId: string }).itemId.trim() : "";
  if (!itemId) return undefined;
  const { getAccountData, withTrips } = await import("./account-core");
  const data = await getAccountData(ownerEmail);
  const trip = withTrips(data).trips.find((row) => row.shareId === chatKey);
  return snapshotItemRef(trip?.itinerary, itemId) ?? snapshotItemRef(trip?.travelerPublication?.itinerary, itemId) ?? undefined;
}

export async function itemRefForTrip(ownerEmail: string, tripId: string, shareId: string, raw: unknown) {
  if (!raw || typeof raw !== "object") return undefined;
  const itemId = typeof (raw as { itemId?: unknown }).itemId === "string" ? (raw as { itemId: string }).itemId.trim() : "";
  if (!itemId) return undefined;
  const { getAccountData, withTrips } = await import("./account-core");
  const data = await getAccountData(ownerEmail);
  const trips = withTrips(data).trips;
  const trip = trips.find((row) => row.id === tripId) ?? trips.find((row) => row.shareId === shareId);
  return snapshotItemRef(trip?.itinerary, itemId) ?? snapshotItemRef(trip?.travelerPublication?.itinerary, itemId) ?? undefined;
}
