"use client";

import { createThreeDSecureSession, DuffelCardForm, useDuffelCardFormActions } from "@duffel/components";
import BookingAssistant from "@/components/BookingAssistant";
import type { FlightOption } from "@/lib/duffel-flight-results";
import { useEffect, useState } from "react";
import { passengerReadback, READBACK_COPY, readbackLang } from "@/lib/passenger-readback";

export type ReviewTraveler = { firstName: string; lastName: string; email: string; bornOn: string; title: string; gender: string; phone: string; passportNumber: string; passportCountry: string; passportExpires: string };
type BookingResult = { status: "confirmed" | "pending" | "not_booked"; bookingReference?: string; orderId?: string; offerId?: string; requestId?: string; airline?: string; assistantReceipt?: string; manageUrl?: string; emailSent?: boolean; testMode?: boolean; totalAmount?: string; totalCurrency?: string; message?: string; itinerary?: string[]; diagnostic?: { cause: string; duffelStatus?: number; duffelError?: { code?: string; type?: string } } };
type FinalPrice = { amount: string; currency: string; expires: number; priceToken: string };

const bookingNotice = "Airline fare rules and conditions of carriage govern your booking. Your traveler information is processed by Duffel and the airline to arrange your flight.";
const toIsoDate = (value: string) => { const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!match) return ""; const [, month, day, year] = match; const parsed = new Date(`${year}-${month}-${day}T12:00:00`); return Number.isNaN(parsed.getTime()) || parsed.getMonth() + 1 !== Number(month) || parsed.getDate() !== Number(day) ? "" : `${year}-${month}-${day}`; };
const countryCode = (value: string) => value.match(/\(([A-Z]{2})\)$/)?.[1] ?? value;

function clearTravelerDraft() {
  try { sessionStorage.removeItem("whiteGloveTravelerDraft"); } catch { /* storage can be blocked */ }
}

/** Card entry and Pay. Loaded only when the payment step mounts, so Stripe is not fetched on review open. */
export default function DuffelFlightCheckout({ flight, travelers, clientKey, privateBooking, onEdit }: { flight: FlightOption; travelers: ReviewTraveler[]; clientKey: string; privateBooking: boolean; onEdit: () => void }) {
  const { ref, createCardForTemporaryUse } = useDuffelCardFormActions();
  const [cardId, setCardId] = useState("");
  const [price, setPrice] = useState<FinalPrice | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [namesConfirmed, setNamesConfirmed] = useState(false);
  const [copyLang, setCopyLang] = useState<keyof typeof READBACK_COPY>("en");
  useEffect(() => { setCopyLang(readbackLang(document.documentElement.lang)); }, []);
  const copy = READBACK_COPY[copyLang];
  const readback = passengerReadback(travelers);
  const [message, setMessage] = useState("");
  const [booking, setBooking] = useState<BookingResult | null>(null);
  const [loading, setLoading] = useState(false);

  async function quote(id: string) {
    setCardId(id); setPrice(null); setConfirmed(false); setLoading(true); setMessage("");
    try {
      const response = await fetch("/api/flights/price", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offerId: flight.id, cardId: id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      setPrice(result);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not confirm the final price."); }
    finally { setLoading(false); }
  }

  async function bookFlight() {
    if (!cardId || !price || !confirmed || !namesConfirmed || loading) return;
    if (price.expires <= Date.now()) { setConfirmed(false); setPrice(null); setMessage("The final price has expired. Refresh it before paying."); return; }
    setLoading(true); setMessage("");
    let submitted = false;
    try {
      const session = await createThreeDSecureSession(clientKey, cardId, flight.id, [], true);
      if (session.status !== "ready_for_payment") throw new Error("Your bank did not verify the payment. The booking has not been submitted.");
      const normalizedTravelers = travelers.map(traveler => ({ ...traveler, bornOn: toIsoDate(traveler.bornOn), passportCountry: countryCode(traveler.passportCountry), passportExpires: traveler.passportExpires ? toIsoDate(traveler.passportExpires) : "" }));
      submitted = true;
      const response = await fetch("/api/flights/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offerId: flight.id, threeDSecureSessionId: session.id, travelers: normalizedTravelers, priceToken: price.priceToken }) });
      const result = await response.json();
      if (result.status === "pending" || result.status === "confirmed" || result.status === "not_booked") { clearTravelerDraft(); setBooking(result); return; }
      if (result.status === "not_submitted" || (response.status >= 400 && response.status < 500)) { submitted = false; setPrice(null); setConfirmed(false); }
      throw new Error(result.message ?? "Could not confirm the booking.");
    } catch (error) {
      if (submitted) setBooking({ status: "pending", offerId: flight.id, message: "The booking outcome is uncertain. Do not pay again. Contact booking support." });
      else setMessage(error instanceof Error ? error.message : "Could not verify the payment.");
    } finally { setLoading(false); }
  }

  if (booking) return <section className="mt-8 border border-[var(--gold)] bg-[#FAF8F3] p-6" aria-live="polite">
    {booking.status === "not_booked" ? <>
      <h2 className="text-2xl text-[var(--navy)]">Not booked</h2>
      <p className="mt-3">{booking.message}</p>
    </> : booking.status === "pending" ? <>
      <h2 className="text-2xl text-[var(--navy)]">Booking needs confirmation</h2>
      <p className="mt-3">{booking.message}</p>
      <p className="mt-3 break-all text-sm">Offer reference: {booking.offerId ?? flight.id}{booking.requestId && ` · Duffel request: ${booking.requestId}`}</p>
      <a className="mt-4 inline-block underline" href="mailto:contact@whitegloveitineraries.com">Contact booking support</a>
    </> : <>
      <h2 className="text-3xl text-[var(--navy)]">{booking.testMode ? "Test booking confirmed" : "Your flight is booked"}</h2>
      <p className="mt-3">Booking reference: <strong>{booking.bookingReference}</strong></p>
      <p>Airline: {booking.airline ?? flight.airline}</p>
      <p>Total: {booking.totalCurrency} {booking.totalAmount}</p>
      {booking.itinerary?.map((segment, i) => <p key={i} className="mt-2 text-sm">{segment}</p>)}
      <p className="mt-3">{booking.testMode ? "No real ticket or confirmation email was sent." : booking.emailSent ? "A confirmation email was accepted for delivery." : "Your booking is confirmed, but email delivery could not be confirmed. Save your reference and contact support."}</p>
      <p className="mt-3 text-sm">{bookingNotice}</p>
      {booking.manageUrl && <a className="mt-3 inline-block underline" href={booking.manageUrl}>Manage my booking</a>}
      {booking.assistantReceipt && <BookingAssistant receipt={booking.assistantReceipt} />}
    </>}
  </section>;

  return <section className="mt-8 border border-[var(--gold-light)] bg-[#FAF8F3] p-6">
    <section className="mb-5 rounded border border-[var(--gold-light)] bg-white p-4" dir={copyLang === "he" ? "rtl" : "ltr"} lang={copyLang}>
      <h2 className="font-semibold text-[var(--navy)]">{copy.title}</h2>
      <ul className="mt-3 grid gap-3">
        {readback.map((row, index) => (
          <li key={index} className="text-sm leading-6">
            <p><span className="font-semibold">{copy.name}: </span>{row.fullName}</p>
            <p><span className="font-semibold">{copy.born}: </span>{row.bornOn}</p>
            {row.passportName && <p><span className="font-semibold">{copy.passport}: </span>{row.passportName}</p>}
            <button type="button" onClick={onEdit} className="mt-1 underline">{copy.edit}</button>
          </li>
        ))}
      </ul>
      <label className="mt-3 flex gap-3 text-sm leading-6"><input type="checkbox" checked={namesConfirmed} onChange={event => setNamesConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-[var(--navy)]" /> {copy.confirm}</label>
    </section>
    <h2 className="font-semibold text-[var(--navy)]">Secure card entry</h2>
    <p className="mt-3 text-sm leading-6 text-stone-600">Duffel securely collects your card details. The travel supplier charges your card.{!privateBooking && " This screen is admin-only."}</p>
    <div className="mt-5 rounded border border-[var(--gold-light)] bg-white p-4">
      <DuffelCardForm ref={ref} clientKey={clientKey} intent="to-create-card-for-temporary-use" onCreateCardForTemporaryUseSuccess={card => void quote(card.id)} onCreateCardForTemporaryUseFailure={error => { setCardId(""); setPrice(null); setConfirmed(false); setMessage(error.message); }} />
    </div>
    <button type="button" disabled={loading} onClick={createCardForTemporaryUse} className="mt-5 border border-[var(--gold)] px-4 py-3 text-xs font-bold text-[var(--navy)]">Verify card and final price</button>
    {cardId && !price && <button type="button" disabled={loading} onClick={() => void quote(cardId)} className="ml-3 underline">Refresh final price</button>}
    {price && <>
      <p className="mt-5 text-xl font-semibold">Final total for {travelers.length}: {price.currency} {price.amount}</p>
      <p className="mt-2 text-sm">Includes the card price and applicable supplier charges. {bookingNotice} {privateBooking && <a href="/private-booking/booking-terms" className="underline" target="_blank" rel="noreferrer">Booking terms</a>}</p>
      <label className="mt-4 flex gap-3 text-sm leading-6"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-[var(--navy)]" /> I confirm the traveler details and accept the fare rules and final total. The confirmation will be emailed to the first traveler.</label>
      <button type="button" disabled={!confirmed || !namesConfirmed || loading} onClick={bookFlight} className="mt-5 w-full bg-[var(--navy)] px-5 py-4 font-bold text-white disabled:opacity-50">{loading ? "Confirming with airline…" : `Book and pay ${price.currency} ${price.amount}`}</button>
    </>}
    {message && <p role="status" className="mt-4 text-sm">{message}</p>}
  </section>;
}
