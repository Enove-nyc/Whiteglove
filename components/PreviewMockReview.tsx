"use client";

import { useState } from "react";
import { passengerReadback, READBACK_COPY } from "@/lib/passenger-readback";

const traveler = {
  firstName: "Dina",
  lastName: "Preview",
  bornOn: "04/12/1990",
  passportNumber: "X1234567",
};

/** Preview-only review. Does not load Stripe or Duffel card scripts, and never books. */
export default function PreviewMockReview() {
  const copy = READBACK_COPY.en;
  const [namesConfirmed, setNamesConfirmed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const rows = passengerReadback([traveler]);
  const locked = !namesConfirmed || !confirmed;

  return (
    <section dir="ltr" className="mx-auto max-w-3xl px-5 py-20 sm:px-8">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--gold-ink)]">Flight review</p>
      <h1 className="mt-4 font-[family-name:var(--font-display)] text-5xl text-[var(--navy)]">Your selected flight</h1>
      <p className="mt-4 text-sm text-stone-600">QA Air · New York (JFK) to Milan (MXP)</p>
      <section className="mt-8 border border-[var(--gold-light)] bg-[#FAF8F3] p-6">
        <section className="mb-5 rounded border border-[var(--gold-light)] bg-white p-4">
          <h2 className="font-semibold text-[var(--navy)]">{copy.title}</h2>
          <ul className="mt-3 grid gap-3">
            {rows.map((row, index) => (
              <li key={index} className="text-sm leading-6">
                <p><span className="font-semibold">{copy.name}: </span>{row.fullName}</p>
                <p><span className="font-semibold">{copy.born}: </span>{row.bornOn}</p>
                {row.passportName && <p><span className="font-semibold">{copy.passport}: </span>{row.passportName}</p>}
              </li>
            ))}
          </ul>
          <label className="mt-3 flex gap-3 text-sm leading-6">
            <input type="checkbox" checked={namesConfirmed} onChange={(event) => setNamesConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-[var(--navy)]" />
            {copy.confirm}
          </label>
        </section>
        <p className="mt-5 text-xl font-semibold">Final total for 1: USD 420.00</p>
        <label className="mt-4 flex gap-3 text-sm leading-6">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-[var(--navy)]" />
          I confirm the traveler details and accept the fare rules and final total. The confirmation will be emailed to the first traveler.
        </label>
        <button type="button" disabled={locked} className="mt-5 w-full bg-[var(--navy)] px-5 py-4 font-bold text-white disabled:opacity-50">
          Book and pay USD 420.00
        </button>
        {locked && <p className="mt-3 text-sm text-stone-600">{copy.payBlocked}</p>}
      </section>
    </section>
  );
}
