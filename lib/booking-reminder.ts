import { DateTime, IANAZone } from "luxon";

export const BOOKING_REMINDER_TYPES = ["Flight check-in", "Hotel check-in", "Booking follow-up"] as const;
export type BookingReminderType = (typeof BOOKING_REMINDER_TYPES)[number];

export function bookingReminderTime(local: string, zone: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) || !IANAZone.isValidZone(zone)) return null;
  const date = DateTime.fromISO(local, { zone });
  if (!date.isValid || date.toFormat("yyyy-MM-dd'T'HH:mm") !== local || date.getPossibleOffsets().length !== 1) return null;
  return date.toMillis();
}

export const DETAIL_FIELDS = ["stays", "transport", "activities", "documents", "contacts", "preferences", "insurance", "deadlines", "notes", "travelerInstructions"] as const;
export type BookingDetails = Record<(typeof DETAIL_FIELDS)[number], string>;
