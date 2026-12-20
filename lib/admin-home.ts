import { DateTime, IANAZone } from "luxon";
import type { BookingDetails, BookingReminderType } from "@/lib/booking-reminder";
import type { FlightItinerary } from "@/lib/flight-itinerary";

/**
 * The four blocks on the admin home, shaped from records that already exist.
 * No network calls live here.
 */

const ZONE = "America/New_York";

export type HomeRow = {
  id: string;
  href: string;
  primary: string;
  secondary: string;
  tertiary: string;
  status?: string;
};

export type HomeAlert = {
  text: string;
  href: string;
  label: string;
};

export type ReminderInput = {
  id: string;
  itineraryId: string;
  kind: BookingReminderType | string;
  local: string;
  zone: string;
  due: number;
  status: string;
};

export type HomeModel = {
  greeting: string;
  departures: HomeRow[];
  reminders: Array<HomeRow & { cancelId: string }>;
  bookings: HomeRow[];
  alerts: HomeAlert[];
};

export function homeGreeting(now: Date, zone = ZONE): string {
  const hour = DateTime.fromJSDate(now, { zone }).hour;
  if (!Number.isFinite(hour)) return "Good day";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function todayIso(now: Date, zone: string): string {
  return DateTime.fromJSDate(now, { zone }).toISODate() ?? "";
}

function formatWhen(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function place(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const cut = trimmed.split(/\s+[—–-]\s+/)[0]?.trim();
  return cut || trimmed;
}

function clientName(itinerary: Pick<FlightItinerary, "passengers" | "title">): string {
  const people = itinerary.passengers.trim();
  if (people) return people.split(/,|\band\b/i)[0]?.trim() || people;
  return itinerary.title.trim() || "Unnamed";
}

function routeOf(itinerary: FlightItinerary, departDate?: string): string {
  const legs = departDate ? itinerary.legs.filter((leg) => leg.departDate === departDate) : itinerary.legs;
  const leg = legs[0] ?? itinerary.legs[0];
  if (!leg) return "Flights";
  const from = place(leg.from);
  const to = place(leg.to);
  if (from && to) return `${from} → ${to}`;
  return from || to || "Flights";
}

function nextLeg(itinerary: FlightItinerary, today: string) {
  return itinerary.legs
    .filter((leg) => /^\d{4}-\d{2}-\d{2}$/.test(leg.departDate) && leg.departDate >= today)
    .sort((a, b) => a.departDate.localeCompare(b.departDate) || a.departTime.localeCompare(b.departTime))[0];
}

function departureStatus(itineraryId: string, reminders: ReminderInput[]): string {
  const open = reminders.filter((item) => item.itineraryId === itineraryId && item.status === "scheduled");
  if (open.some((item) => item.kind === "Flight check-in")) return "Check-in scheduled";
  if (open.some((item) => item.kind === "Hotel check-in")) return "Hotel check-in scheduled";
  if (open.some((item) => item.kind === "Booking follow-up")) return "Follow-up scheduled";
  return "Itinerary saved";
}

export function upcomingDepartures(itineraries: FlightItinerary[], reminders: ReminderInput[], now: Date): HomeRow[] {
  const today = todayIso(now, ZONE);
  const rows: Array<HomeRow & { sort: string }> = [];
  for (const itinerary of itineraries) {
    const leg = nextLeg(itinerary, today);
    if (!leg) continue;
    rows.push({
      id: itinerary.id,
      href: `/admin/flight-itineraries#itinerary-${itinerary.id}`,
      sort: `${leg.departDate}T${leg.departTime || "00:00"}`,
      primary: formatWhen(leg.departDate),
      secondary: clientName(itinerary),
      tertiary: routeOf(itinerary, leg.departDate),
      status: departureStatus(itinerary.id, reminders),
    });
  }
  return rows
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .slice(0, 6)
    .map((row) => ({ id: row.id, href: row.href, primary: row.primary, secondary: row.secondary, tertiary: row.tertiary, status: row.status }));
}

function reminderZone(zone: string): string {
  return IANAZone.isValidZone(zone) ? zone : ZONE;
}

export function remindersDueToday(reminders: ReminderInput[], itineraries: FlightItinerary[], now: Date): Array<HomeRow & { cancelId: string }> {
  return reminders
    .filter((item) => item.status === "scheduled")
    .filter((item) => {
      const zone = reminderZone(item.zone);
      const today = todayIso(now, zone);
      return item.local.slice(0, 10) === today;
    })
    .sort((a, b) => a.due - b.due)
    .slice(0, 8)
    .map((item) => {
      const itinerary = itineraries.find((row) => row.id === item.itineraryId);
      const when = DateTime.fromISO(item.local, { zone: reminderZone(item.zone) });
      return {
        id: item.id,
        cancelId: item.id,
        href: `/admin/flight-itineraries?view=bookings#booking-reminders`,
        primary: item.kind,
        secondary: itinerary ? clientName(itinerary) : "Client",
        tertiary: when.isValid ? when.toFormat("h:mm a") : item.local,
      };
    });
}

function bookingNote(details: BookingDetails | undefined, route: string): string {
  if (!details) return route;
  if (details.stays.trim()) return route === "Flights" ? "Hotel note" : `${route}, hotel note`;
  if (details.transport.trim()) return route === "Flights" ? "Transport note" : `${route}, transport note`;
  if (details.deadlines.trim() || details.notes.trim()) return route === "Flights" ? "Booking note" : `${route}, booking note`;
  return route;
}

export function recentBookings(
  itineraries: FlightItinerary[],
  details: Record<string, BookingDetails> | null,
): HomeRow[] {
  return [...itineraries]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 6)
    .map((itinerary) => {
      const recorded = formatWhen(itinerary.createdAt.slice(0, 10));
      const route = routeOf(itinerary);
      return {
        id: itinerary.id,
        href: `/admin/flight-itineraries?view=bookings#itinerary-${itinerary.id}`,
        primary: recorded || "Saved",
        secondary: clientName(itinerary),
        tertiary: bookingNote(details?.[itinerary.id], route),
      };
    });
}

export function messageAlert(waiting: number): HomeAlert | null {
  if (waiting < 1) return null;
  return {
    text: waiting === 1 ? "One message has not been answered." : `${waiting} messages have not been answered.`,
    href: "/admin/messages",
    label: "Open messages",
  };
}

export function failedReminderAlert(failed: number): HomeAlert | null {
  if (failed < 1) return null;
  return {
    text: failed === 1 ? "A reminder failed to send." : `${failed} reminders failed to send.`,
    href: "/admin/flight-itineraries?view=bookings#booking-reminders",
    label: "Review reminders",
  };
}

export function siteClosedAlert(closed: boolean): HomeAlert | null {
  if (!closed) return null;
  return {
    text: "The website is closed to the public.",
    href: "/admin/settings/website",
    label: "Review website access",
  };
}

export function connectionAlert(missingVars: string[]): HomeAlert | null {
  if (missingVars.length === 0) return null;
  const only = missingVars.length === 1 ? missingVars[0] : "";
  const text =
    missingVars.length > 1
      ? `${missingVars.length} connections the site needs are not set.`
      : only.startsWith("UPSTASH")
        ? "The private store is not connected."
        : only === "DATABASE_URL"
          ? "The content database is not connected."
          : only === "ADMIN_PASSWORD"
            ? "The shared admin password is not set."
            : "A connection the site needs is not set.";
  return { text, href: "/admin/settings/connections", label: "Review connections" };
}

export function homeAlerts(input: {
  waitingMessages: number;
  failedReminders: number;
  siteClosed: boolean;
  missingConnections: string[];
}): HomeAlert[] {
  return [
    messageAlert(input.waitingMessages),
    failedReminderAlert(input.failedReminders),
    siteClosedAlert(input.siteClosed),
    connectionAlert(input.missingConnections),
  ].filter((alert): alert is HomeAlert => alert !== null);
}
