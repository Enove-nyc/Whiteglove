"use server";

import { FLIGHT_EXTRA_FIELDS, flightPassengerRows } from "@/lib/flight-passenger-details";

import { revalidatePath } from "next/cache";
import { BOOKING_REMINDER_TYPES, DETAIL_FIELDS, bookingReminderTime, type BookingDetails } from "@/lib/booking-reminder";
import { cancelBookingReminder, removeBookingDetails, saveBookingDetails, scheduleBookingReminder } from "@/lib/booking-reminder-store";
import { currentAdmin } from "@/lib/admin-current";
import { mayUse } from "@/lib/admin-permissions";
import {
  flightItineraryFromInput,
  flightItineraryProblem,
  type FlightDirection,
  type FlightItineraryInput,
  type FlightLeg,
} from "@/lib/flight-itinerary";
import {
  addFlightItinerary,
  updateFlightItinerary,
  flightItineraryStoreAvailable,
  removeFlightItinerary,
  listFlightItineraries,
} from "@/lib/flight-itinerary-store";

export type ActionResult = { ok: boolean; message: string };

// A server action is its own door — checked here as well as by the layout's
// AreaGate, because anything that knows its name can call it. Flight
// itineraries sit in the "money" area with Duffel and the travel providers:
// they are about the flights the owner sells, not the site's content.
async function gate(): Promise<ActionResult | null> {
  const { identity, areas } = await currentAdmin();
  if (!identity) return { ok: false, message: "Please sign in." };
  if (!mayUse(areas, "money")) return { ok: false, message: "Your sign-in does not cover this." };
  if (!flightItineraryStoreAvailable()) {
    return { ok: false, message: "This needs the private store connected before an itinerary can be saved." };
  }
  return null;
}

function str(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * One direction's legs, which arrive as a single JSON field so the form can
 * hold as many as it likes. Each leg is stamped with the direction it came
 * from — the client cannot be trusted to have set it.
 */
function parseLegs(formData: FormData, key: string, direction: FlightDirection): Array<Omit<FlightLeg, "id">> {
  const raw = formData.get(key);
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((leg) => ({
      direction,
      connectionType:
        leg?.connectionType === "airline" || leg?.connectionType === "separate" ? leg.connectionType : undefined,
      airline: typeof leg?.airline === "string" ? leg.airline : "",
      flightNumber: typeof leg?.flightNumber === "string" ? leg.flightNumber : "",
      from: typeof leg?.from === "string" ? leg.from : "",
      to: typeof leg?.to === "string" ? leg.to : "",
      departDate: typeof leg?.departDate === "string" ? leg.departDate : "",
      departTime: typeof leg?.departTime === "string" ? leg.departTime : "",
      arriveDate: typeof leg?.arriveDate === "string" ? leg.arriveDate : "",
      arriveTime: typeof leg?.arriveTime === "string" ? leg.arriveTime : "",
      cabin: typeof leg?.cabin === "string" ? leg.cabin : "",
      confirmation: typeof leg?.confirmation === "string" ? leg.confirmation : "",
      extra: Object.fromEntries(Object.keys(FLIGHT_EXTRA_FIELDS).map(key => [key, typeof leg?.extra?.[key] === "string" ? leg.extra[key].slice(0, 240) : ""])),
      passengerDetails: flightPassengerRows(leg?.passengerDetails),
      notes: typeof leg?.notes === "string" ? leg.notes : "",
    }));
  } catch {
    return [];
  }
}

export async function addFlightItineraryAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const denied = await gate();
  if (denied) return denied;

  const input: FlightItineraryInput = {
    title: str(formData, "title"),
    passengers: str(formData, "passengers"),
    reference: str(formData, "reference"),
    notes: str(formData, "notes"),
    // Outbound first, then the return — the order the customer reads them in.
    legs: [
      ...parseLegs(formData, "legsOutbound", "outbound"),
      ...parseLegs(formData, "legsReturn", "return"),
    ],
  };

  const problem = flightItineraryProblem(input);
  if (problem) return { ok: false, message: problem };

  const itinerary = flightItineraryFromInput(input);
  const existingId = str(formData, "itineraryId");
  if (existingId) {
    if (!await updateFlightItinerary(existingId, itinerary)) return { ok: false, message: "This itinerary could not be updated. Refresh and try again." };
    return { ok: true, message: "Changes saved to the existing itinerary." };
  }
  if (!(await addFlightItinerary(itinerary))) return { ok: false, message: "That could not be saved." };
  return { ok: true, message: "Saved. It has a link to send below." };
}

export async function removeFlightItineraryAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const denied = await gate();
  if (denied) return denied;

  const id = str(formData, "id");
  if (!id) return { ok: false, message: "Nothing to remove." };
  if (!(await removeFlightItinerary(id))) return { ok: false, message: "That could not be removed." };
  await removeBookingDetails(id).catch(() => console.error("[booking details] Could not remove notes."));
  return { ok: true, message: "Removed. Its link no longer works." };
}

export async function scheduleBookingReminderAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const denied = await gate();
  if (denied) return denied;
  const itineraryId = str(form, "itineraryId");
  const to = str(form, "to").toLowerCase();
  const kind = BOOKING_REMINDER_TYPES.find(type => type === form.get("kind"));
  const details = str(form, "details");
  const local = str(form, "local");
  const zone = str(form, "zone");
  const due = bookingReminderTime(local, zone);
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to) || to.length > 254) return { ok: false, message: "Enter one valid recipient email address." };
  if (!kind || !details || details.length > 1000) return { ok: false, message: "Choose a reminder type and enter a message of up to 1,000 characters." };
  if (!due || due <= Date.now()) return { ok: false, message: "Choose a future local time and a valid time zone, such as America/New_York. Avoid the hour when clocks change." };

  try {
    const itineraries = await listFlightItineraries(true);
    if (!itineraries.some(item => item.id === itineraryId)) return { ok: false, message: "Save the itinerary before scheduling a reminder." };
    const scheduled = await scheduleBookingReminder({ itineraryId, to, kind, details, local, zone, due });
    if (!scheduled) return { ok: false, message: "A reminder of this type already exists for that recipient and time." };
    revalidatePath("/admin/flight-itineraries");
    revalidatePath("/admin");
    return { ok: true, message: "Reminder scheduled." };
  } catch {
    return { ok: false, message: "Could not schedule the reminder. Please try again." };
  }
}

export async function cancelBookingReminderAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const denied = await gate();
  if (denied) return denied;
  try {
    if (!await cancelBookingReminder(str(form, "id"))) return { ok: false, message: "This reminder is no longer scheduled." };
    revalidatePath("/admin/flight-itineraries");
    revalidatePath("/admin");
    return { ok: true, message: "Reminder cancelled." };
  } catch {
    return { ok: false, message: "Could not cancel the reminder. Please try again." };
  }
}

export async function saveBookingDetailsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const denied = await gate();
  if (denied) return denied;
  const id = str(form, "itineraryId");
  const details = Object.fromEntries(DETAIL_FIELDS.map(field => [field, str(form, field)])) as BookingDetails;
  if (Object.values(details).some(value => value.length > 3000)) return { ok: false, message: "Keep each section under 3,000 characters." };
  try {
    if (!(await listFlightItineraries(true)).some(item => item.id === id)) return { ok: false, message: "This itinerary no longer exists." };
    await saveBookingDetails(id, details);
    revalidatePath("/admin/flight-itineraries");
    revalidatePath("/admin");
    return { ok: true, message: "Booking details saved." };
  } catch {
    return { ok: false, message: "Could not save the booking details. Please try again." };
  }
}
