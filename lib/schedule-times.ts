/**
 * One schedule-time model for the planner, shared view, traveler view, search,
 * print/PDF, calendar export and the native trip payload.
 *
 * An entered start is never replaced by a route calculation. Estimated arrival,
 * travel minutes and a real check-in clock stay separate. checkInTime null means
 * the check-in time was not provided.
 */

import { flightArrivalDate, type ItinActivity, type ItinFlight, type ItinLodging } from "@/data/itinerary";
import { airportRecord, zoneForAirport } from "@/lib/native-trip-zones";
import { zoneName } from "@/lib/zone-name";

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type ScheduleEndpoint = {
  date: string;
  time: string | null;
  timeZone?: string;
  dayOffset: number;
  nextDay: boolean;
};

export type ScheduleConflict = {
  late: boolean;
  scheduledStart: string;
  estimatedArrival: string;
};

export type ActivitySchedule = {
  scheduledStart: string | null;
  estimatedArrival: string | null;
  travelMinutes: number | null;
  isEstimate: boolean;
  conflict: ScheduleConflict | null;
};

export type StaySchedule = {
  checkInTime: string | null;
  estimatedArrival: string | null;
  stayingTonight: string;
  checkInLabel: string;
};

export type FlightSchedule = {
  start: ScheduleEndpoint;
  end: ScheduleEndpoint | null;
};

export type AirportReminder = {
  beAtAirportBy: string;
  travelMinutes: number | null;
  leaveBy: string | null;
  label: "be-at-airport" | "leave-by";
  leadMinutes: number;
  date: string;
  dayOffset: number;
  text: string;
};

export const DEFAULT_AIRPORT_LEAD_MINUTES = 180;

function clock(value?: string | null): string | null {
  const v = value?.trim();
  return v && CLOCK.test(v) ? v : null;
}

function mins(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

function hhmm(total: number): string {
  const n = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}

function dayDiff(from: string, to: string): number {
  if (!DATE.test(from) || !DATE.test(to)) return 0;
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}

function endpoint(date: string, time: string | null, timeZone: string | undefined, originDate: string): ScheduleEndpoint {
  const dayOffset = dayDiff(originDate, date);
  return {
    date,
    time,
    ...(timeZone ? { timeZone } : {}),
    dayOffset,
    nextDay: dayOffset >= 1,
  };
}

export function activitySchedule(activity: Pick<ItinActivity, "startTime"> & { arrivalTime?: string; travelMinutesFromPrev?: number | null }): ActivitySchedule {
  const scheduledStart = clock(activity.startTime);
  const estimatedArrival = clock(activity.arrivalTime);
  const travel = activity.travelMinutesFromPrev;
  const travelMinutes = typeof travel === "number" && travel > 0 ? Math.round(travel) : null;
  const late = Boolean(scheduledStart && estimatedArrival && mins(estimatedArrival) > mins(scheduledStart));
  return {
    scheduledStart,
    estimatedArrival,
    travelMinutes,
    isEstimate: scheduledStart === null && estimatedArrival !== null,
    conflict: late && scheduledStart && estimatedArrival ? { late: true, scheduledStart, estimatedArrival } : null,
  };
}

/** The clock a schedule line should show. Entered start wins over computed arrival. */
export function displayedActivityTime(activity: Pick<ItinActivity, "startTime"> & { arrivalTime?: string }): string | null {
  const schedule = activitySchedule(activity);
  return schedule.scheduledStart ?? schedule.estimatedArrival;
}

/** A placeholder stay name such as "A hotel on the lakefront in Bellagio" names the town, not a property. */
function stayPlaceLabel(stay: { name?: string; address?: string }): string {
  const name = stay.name?.trim() || "";
  const address = stay.address?.trim() || "";
  if (/^(a|an)\s/i.test(name) && address) {
    const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
    const locality = parts.find((part) => !/\d/.test(part));
    if (locality && name.toLowerCase().includes(locality.toLowerCase())) return locality;
  }
  return name || "your stay";
}

export function staySchedule(stay: Pick<ItinLodging, "name"> & { address?: string; checkInTime?: string | null }, estimatedArrival?: string | null): StaySchedule {
  const checkInTime = clock(stay.checkInTime ?? null);
  const name = stayPlaceLabel(stay);
  return {
    checkInTime,
    estimatedArrival: clock(estimatedArrival ?? null),
    stayingTonight: "Staying tonight: " + name,
    checkInLabel: checkInTime ? "Check-in " + checkInTime : "Check-in time not provided",
  };
}

export function flightSchedule(
  flight: Pick<ItinFlight, "date" | "departTime" | "arriveTime" | "arriveDate" | "stops">,
  zones?: { from?: string; to?: string },
): FlightSchedule {
  const arrivalDate = flightArrivalDate(flight as ItinFlight);
  return {
    start: endpoint(flight.date, clock(flight.departTime), zones?.from, flight.date),
    end: clock(flight.arriveTime) || arrivalDate !== flight.date
      ? endpoint(arrivalDate, clock(flight.arriveTime), zones?.to, flight.date)
      : null,
  };
}

function format12(value: string): string {
  const total = mins(value);
  const h24 = Math.floor(total / 60);
  const m = total % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}:${String(m).padStart(2, "0")} ${suffix}`;
}

function previousDate(date: string): string {
  const t = Date.parse(date + "T00:00:00Z");
  if (Number.isNaN(t)) return date;
  return new Date(t - 86400000).toISOString().slice(0, 10);
}

export function airportReminder(input: {
  departureDate: string;
  departureTime?: string;
  leadMinutes?: number;
  beAtAirportBy?: string;
  travelMinutes?: number | null;
}): AirportReminder | null {
  const depart = clock(input.departureTime);
  if (!depart || !DATE.test(input.departureDate)) return null;
  const lead = typeof input.leadMinutes === "number" && input.leadMinutes >= 0 ? Math.round(input.leadMinutes) : DEFAULT_AIRPORT_LEAD_MINUTES;
  const explicit = clock(input.beAtAirportBy);
  const beAt = explicit ?? hhmm(mins(depart) - lead);
  let date = input.departureDate;
  let dayOffset = 0;
  if (!explicit && mins(depart) - lead < 0) {
    date = previousDate(input.departureDate);
    dayOffset = -1;
  }
  const travel = typeof input.travelMinutes === "number" && input.travelMinutes > 0 ? Math.round(input.travelMinutes) : null;
  if (travel === null) {
    return {
      beAtAirportBy: beAt,
      travelMinutes: null,
      leaveBy: null,
      label: "be-at-airport",
      leadMinutes: lead,
      date,
      dayOffset,
      text: `Be at the airport by ${format12(beAt)}`,
    };
  }
  let leaveDate = date;
  let leaveOffset = dayOffset;
  if (mins(beAt) - travel < 0) {
    leaveDate = previousDate(date);
    leaveOffset = dayOffset - 1;
  }
  const leave = hhmm(mins(beAt) - travel);
  return {
    beAtAirportBy: beAt,
    travelMinutes: travel,
    leaveBy: leave,
    label: "leave-by",
    leadMinutes: lead,
    date: leaveDate,
    dayOffset: leaveOffset,
    text: `Leave by ${format12(leave)}`,
  };
}

function monthDay(date: string): string {
  if (!DATE.test(date)) return date;
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

function airportCity(raw?: string): string {
  return airportRecord(raw)?.city || raw?.trim() || "";
}

/**
 * Departure and arrival each in that airport's local date and zone.
 * An overnight arrival is marked "next day".
 */
export function flightJourneyLabel(
  flight: Pick<ItinFlight, "date" | "departTime" | "arriveTime" | "arriveDate" | "stops" | "from" | "to">,
): string {
  const schedule = flightSchedule(flight, { from: zoneForAirport(flight.from), to: zoneForAirport(flight.to) });
  const fromCity = airportCity(flight.from);
  const toCity = airportCity(flight.to);
  const fromZone = schedule.start.timeZone ? zoneName(schedule.start.timeZone, "en") : "";
  const depart = schedule.start.time ? format12(schedule.start.time) : "";
  const departLine = ["Depart", flight.from, [monthDay(schedule.start.date), depart].filter(Boolean).join(", "), fromZone || (fromCity ? fromCity + " time" : "")].filter(Boolean).join(" · ");
  if (!schedule.end) return departLine;
  const toZone = schedule.end.timeZone ? zoneName(schedule.end.timeZone, "en") : "";
  const arrive = schedule.end.time ? format12(schedule.end.time) : "";
  const arriveLine = ["Arrive", flight.to, [monthDay(schedule.end.date), arrive].filter(Boolean).join(", "), toZone || (toCity ? toCity + " time" : ""), schedule.end.nextDay ? "Next day" : ""].filter(Boolean).join(" · ");
  return departLine + "\n" + arriveLine;
}


/** On its arrival day, an overnight flight is only the arrival: its own time and city. */
export function flightArrivalDayLabel(
  flight: Pick<ItinFlight, "date" | "departTime" | "arriveTime" | "arriveDate" | "stops" | "from" | "to">,
): string {
  const schedule = flightSchedule(flight, { from: zoneForAirport(flight.from), to: zoneForAirport(flight.to) });
  const toCity = airportCity(flight.to);
  const arrive = schedule.end?.time ? format12(schedule.end.time) : "";
  return ["Arrives", arrive, toCity ? "in " + toCity : ""].filter(Boolean).join(" ");
}


/** Flight summary lines such as "Depart · New York (JFK) · June 13, 6:30 PM · Eastern Time". */
export function localizeFlightLabel(text: string | undefined, lang: "en" | "es" | "he"): string {
  if (!text || lang === "en") return text ?? "";
  const words: Record<"es" | "he", [string, string][]> = {
    es: [
      ["Depart", "Salida"], ["Arrives", "Llega"], ["Arrive", "Llegada"], ["Next day", "Al día siguiente"],
      ["Eastern Time", "hora del Este"], ["Central European Time", "hora de Europa Central"],
      ["New York", "Nueva York"], ["Milan", "Milán"],
      ["June", "junio"], ["January", "enero"], ["February", "febrero"], ["March", "marzo"], ["April", "abril"], ["May", "mayo"], ["July", "julio"], ["August", "agosto"], ["September", "septiembre"], ["October", "octubre"], ["November", "noviembre"], ["December", "diciembre"],
    ],
    he: [
      ["Depart", "יציאה"], ["Arrives", "נוחתים"], ["Arrive", "הגעה"], ["Next day", "למחרת"],
      ["Eastern Time", "שעון החוף המזרחי"], ["Central European Time", "שעון מרכז אירופה"],
      ["New York", "ניו יורק"], ["Milan", "מילאנו"],
      ["June", "יוני"], ["January", "ינואר"], ["February", "פברואר"], ["March", "מרץ"], ["April", "אפריל"], ["May", "מאי"], ["July", "יולי"], ["August", "אוגוסט"], ["September", "ספטמבר"], ["October", "אוקטובר"], ["November", "נובמבר"], ["December", "דצמבר"],
    ],
  };
  let out = text;
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const locale = lang === "es" ? "es-ES" : "he-IL";
  out = out.replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})\b/g, (_m, mon: string, day: string) => {
    const idx = MONTHS.indexOf(mon);
    if (idx < 0) return _m;
    return new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2026, idx, Number(day))));
  });
  for (const [en, translated] of words[lang]) out = out.split(en).join(translated);
  if (lang === "es") if (out.startsWith("Llega")) out = out.replace(" in ", " en ");
  if (lang === "he") {
    out = out.replaceAll("→", "←");
    if (out.startsWith("נוחתים")) out = out.replace(" in ", " ב");
  }
  return out;
}

/** Drop the stay name from the front of its address, so "Bellagio" is not repeated before "Bellagio, Lake Como". */
export function lodgingPlaceBesideName(stayName: string, address: string | undefined): string {
  const place = address?.trim() ?? "";
  const nameKey = stayName.trim().toLowerCase();
  if (!place || !nameKey) return place;
  if (place.toLowerCase() === nameKey) return "";
  if (place.toLowerCase().startsWith(nameKey)) return place.slice(stayName.trim().length).replace(/^\s*[,—-]\s*/, "").trim();
  return place;
}
