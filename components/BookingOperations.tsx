"use client";

import { useActionState } from "react";
import { cancelBookingReminderAction, saveBookingDetailsAction, scheduleBookingReminderAction } from "@/app/admin/flight-itineraries/actions";
import { BOOKING_REMINDER_TYPES, DETAIL_FIELDS, type BookingDetails } from "@/lib/booking-reminder";
import type { BookingReminder } from "@/lib/booking-reminder-store";

const fields = {
  stays: ["Hotels and stays", "Property, address, confirmation, check-in and check-out"],
  transport: ["Transfers and transportation", "Train, car rental, pickup time, location and contact"],
  activities: ["Activities and reservations", "Time, meeting point, tickets and reservation details"],
  documents: ["Tickets and documents", "Which files were received and where you keep them"],
  contacts: ["Traveler and local contacts", "Preferred contact, travel companion, hotel desk or local operator"],
  preferences: ["Traveler preferences and requests", "Meal, seating, accessibility or assistance requests"],
  insurance: ["Travel insurance", "Provider, policy reference and assistance number"],
  deadlines: ["Booking status and deadlines", "Ticketing, payment due dates, cancellation windows and items to confirm"],
  notes: ["Private notes and follow-ups", "Special requests, outstanding items and next steps"],
  travelerInstructions: ["Traveler instructions · shown on the shared itinerary", "Hotel address, pickup instructions, meeting point or other information to share"],
};
const input = "mt-1 block min-h-11 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm";
const button = "min-h-11 rounded-md bg-[var(--navy)] px-4 text-sm font-semibold text-white disabled:opacity-50";
const statusLabels = { scheduled: "Scheduled", sending: "Sending", accepted: "Accepted by email provider", failed: "Send unconfirmed", cancelled: "Cancelled" };

function CancelButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(cancelBookingReminderAction, null);
  return <form action={action}>
    <input type="hidden" name="id" value={id} />
    <button className="min-h-11 text-sm font-semibold underline" disabled={pending}>Cancel reminder</button>
    {state && <p role="status" className="text-sm">{state.message}</p>}
  </form>;
}

export default function BookingOperations({ itineraryId, details, reminders }: {
  itineraryId: string;
  details?: BookingDetails;
  reminders: BookingReminder[];
}) {
  const [saved, save, saving] = useActionState(saveBookingDetailsAction, null);
  const [scheduled, schedule, scheduling] = useActionState(scheduleBookingReminderAction, null);
  return (
    <div className="mt-4 space-y-3 border-t border-[var(--gold-light)] pt-3">
      <details>
        <summary className="cursor-pointer py-2 font-semibold text-[var(--navy)]">Booking details</summary>
        <p className="mb-3 text-sm text-stone-600">Keep booking records in the private fields. Use Traveler instructions for anything you want people with the itinerary link to see.</p>
        <form action={save} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="itineraryId" value={itineraryId} />
          {DETAIL_FIELDS.map(field => (
            <label className="text-sm font-medium" key={field}>{fields[field][0]}
              <textarea className={input} name={field} rows={3} maxLength={3000} defaultValue={details?.[field]} placeholder={fields[field][1]} />
            </label>
          ))}
          <div className="sm:col-span-2">
            <button className={button} disabled={saving}>{saving ? "Saving…" : "Save booking details"}</button>
            {saved && <p role="status" className="mt-2 text-sm">{saved.message}</p>}
          </div>
        </form>
      </details>
      <details>
        <summary className="cursor-pointer py-2 font-semibold text-[var(--navy)]">Email reminders ({reminders.filter(item => item.status === "scheduled" || item.status === "sending").length} upcoming)</summary>
        <p className="mb-3 text-sm text-stone-600">Use the airline or property’s check-in time. Emails go out on the next 30-minute run and include the flight itinerary link.</p>
        {reminders.length > 0 && <ul className="mb-4 divide-y border-y">
          {reminders.map(item => <li className="py-2 text-sm" key={item.id}>
            <p className="break-words font-medium">{item.kind} · {item.to}</p>
            <p className="text-stone-600">{item.local.replace("T", " ")} · {item.zone} · {statusLabels[item.status]}</p>
            {item.status === "scheduled" && <CancelButton id={item.id} />}
          </li>)}
        </ul>}
        <form action={schedule} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="itineraryId" value={itineraryId} />
          <label className="text-sm font-medium">Recipient email<input className={input} type="email" name="to" required maxLength={254} /></label>
          <label className="text-sm font-medium">Reminder type<select className={input} name="kind">{BOOKING_REMINDER_TYPES.map(type => <option key={type}>{type}</option>)}</select></label>
          <label className="text-sm font-medium">Send date and local time<input className={input} type="datetime-local" name="local" required /></label>
          <label className="text-sm font-medium">Time zone<input className={input} name="zone" placeholder="America/New_York" required maxLength={80} /></label>
          <label className="text-sm font-medium sm:col-span-2">Message to traveler<textarea className={input} name="details" rows={3} required maxLength={1000} placeholder="Online check-in is open. Use the airline app or website to check in." /></label>
          <div className="sm:col-span-2">
            <button className={button} disabled={scheduling}>{scheduling ? "Scheduling…" : "Schedule email"}</button>
            {scheduled && <p role="status" className="mt-2 text-sm">{scheduled.message}</p>}
          </div>
        </form>
      </details>
    </div>
  );
}
