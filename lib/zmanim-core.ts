/**
 * The light half of lib/zmanim: types and pure helpers (coordinates, dates,
 * time zones) that import nothing. lib/zmanim re-exports them, so both names
 * point at the same functions. Code that only needs these (lib/shabbos, the
 * itinerary model, and through them the sign-in and trip-identity routes)
 * imports this file and never loads kosher-zmanim; only callers that compute
 * times (calculateZmanim) load the library.
 */

export type ZmanimInput = {
  /** Display name for attribution. */
  locationName: string;
  latitude: number;
  longitude: number;
  /** IANA timezone, e.g. Europe/Rome. */
  timeZoneId: string;
  /** YYYY-MM-DD */
  date: string;
};

export type ZmanEntry = {
  id: string;
  label: string;
  /** Clarifying note when opinions differ. */
  note?: string;
  /** Local clock time HH:MM, or null when the library could not compute it. */
  time: string | null;
};

export type ZmanimResult = {
  locationName: string;
  date: string;
  timeZoneId: string;
  latitude: number;
  longitude: number;
  algorithm: string;
  attribution: string;
  entries: ZmanEntry[];
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseCoordinates(value: string | null | undefined): { lat: number; lon: number } | null {
  const match = value?.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat, lon };
}

export function isValidZmanimDate(date: string): boolean {
  const match = DATE_RE.exec(date.trim());
  if (!match) return false;
  const parsed = new Date(`${date.trim()}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime());
}

/** Rough IANA-style fixed offset from longitude when no better zone is known. */
export function approximateTimeZoneId(longitude: number): string {
  const hours = Math.round(longitude / 15);
  if (hours === 0) return "UTC";
  const sign = hours > 0 ? "-" : "+"; // Etc/GMT signs are inverted
  return `Etc/GMT${sign}${Math.abs(hours)}`;
}

/** Today's date in a timezone as YYYY-MM-DD. */
export function todayInTimeZone(timeZoneId: string, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZoneId,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fall through to UTC.
  }
  return now.toISOString().slice(0, 10);
}
