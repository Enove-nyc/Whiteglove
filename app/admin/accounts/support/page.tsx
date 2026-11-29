"use client";

import Link from "next/link";
import { useActionState } from "react";
import { viewSupportTrip } from "./actions";

export default function AdminSupportTripPage() {
  const [result, action, pending] = useActionState(viewSupportTrip, null);
  const snapshot = result && "snapshot" in result ? result.snapshot : null;
  return (
    <section className="space-y-4">
      <Link href="/admin/accounts" className="inline-block text-sm underline">← Customers</Link>
      <h1 className="text-2xl font-semibold text-[var(--navy)]">Itinerary support</h1>
      <p className="max-w-2xl text-sm leading-6 text-stone-600">Ask the customer to open their saved trip, select Share with support and create a code. The code works once within one hour. Only the schedule is shown, not private notes, documents, booking references or chat.</p>
      <form action={action} className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">Customer support code
          <input name="code" required autoComplete="off" spellCheck={false} autoCapitalize="none" maxLength={24} placeholder="Paste the customer’s code" className="min-h-11 w-full rounded border px-3 font-mono" />
        </label>
        <button disabled={pending} className="min-h-11 rounded bg-[var(--navy)] px-4 text-white disabled:opacity-50">{pending ? "Opening…" : "Open read-only view"}</button>
      </form>
      {result && "error" in result && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{result.error}</p>}
      {snapshot && (
        <div className="space-y-4 rounded border bg-white p-4 text-sm">
          <div className="flex flex-wrap justify-between gap-2"><strong>Read-only customer snapshot</strong><Link href="/admin/accounts" className="underline">Close view</Link></div>
          <p>{snapshot.startDate} – {snapshot.endDate}</p>
          <h2 className="font-semibold">Flights</h2>
          <ul>{snapshot.flights.map((flight, index) => <li key={index}>{flight.date} {flight.departTime} · {flight.from} → {flight.to} {flight.arriveTime}</li>)}</ul>
          <h2 className="font-semibold">Accommodation</h2>
          <ul>{snapshot.lodging.map((stay, index) => <li key={index}>{stay.checkIn} – {stay.checkOut} · {stay.name}</li>)}</ul>
          <h2 className="font-semibold">Activities</h2>
          <ul>{snapshot.activities.map((stop, index) => <li key={index}>{stop.date} {stop.startTime} · {stop.name}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
