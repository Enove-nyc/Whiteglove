"use client";
import StayTestCheckout from "@/components/StayTestCheckout";
import { useState } from "react";
import type { StayReview } from "@/lib/duffel-stay-review";

export default function StayRateReview({ resultId, guests, rooms, checkIn, checkOut }: { resultId: string; guests: string; rooms: string; checkIn: string; checkOut: string }) {
  const [rates,setRates] = useState<StayReview | null>(null);
  const [quote,setQuote] = useState<StayReview | null>(null);
  const [testMode,setTestMode] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  async function load(step: "rates" | "quote", id: string) {
    setBusy(true); setMessage(""); setQuote(null);
    try {
      const response = await fetch("/api/hotels/" + step, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(step === "rates" ? {resultId:id} : {rateId:id}) });
      const result = await response.json();
      if (!response.ok) throw Error(result.message);
      if (step === "rates") setRates(result.review); else { setQuote(result.review); setTestMode(result.testMode === true); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not check the room."); }
    finally { setBusy(false); }
  }

  const renderRate = (rate: StayReview["rates"][number]) => <div className="mt-3 space-y-1 text-sm">
    <p className="font-semibold">{rate.room} · {rate.name}</p>
    {rate.board && <p>Board: {rate.board.replaceAll("_"," ")}</p>}
    {rate.paymentType && <p>Payment: {rate.paymentType.replaceAll("_"," ")}</p>}
    <p>Total for stay: {rate.total ?? "Not provided"}</p>
    <p>Taxes: {rate.tax ?? "Not provided"} · Fees: {rate.fee ?? "Not provided"}</p>
    <p>Due at property: {rate.dueAtProperty ?? "Not provided"}</p>
    <p>Refund terms:</p>
    {rate.cancellation.length ? rate.cancellation.map((item,i) => <p key={i}>Cancel before {item.before ?? "the stated deadline"}: refund {item.refund ?? "not provided"}</p>) : <p>Refund timeline not supplied. Check the property rate conditions.</p>}
    {rate.conditions.map((condition,i) => <p key={i}>{condition}</p>)}
    {rate.benefits.map((benefit,i) => <p key={i}>{benefit}</p>)}
    <p>Card payment: {rate.cardAllowed ? "Available on this rate" : "Not available or not confirmed"}</p>
  </div>;
  const nights = Math.round((Date.parse(checkOut)-Date.parse(checkIn))/86400000);
  return <div className="mt-4">
    {!rates && <button type="button" disabled={busy} onClick={() => void load("rates",resultId)} className="min-h-11 rounded border border-[var(--gold)] px-4 text-sm font-semibold">View room rates</button>}
    {rates && !quote && rates.rates.map(rate => <div key={rate.id} className="mt-3 rounded border border-stone-200 p-3">
      {renderRate(rate)}
      <button type="button" disabled={busy} onClick={() => void load("quote",rate.id)} className="mt-3 min-h-11 rounded border border-[var(--gold)] px-4 text-sm">Check final quote</button>
    </div>)}
    {rates && !rates.rates.length && <p>No room rates were returned.</p>}
    {quote && <section className="mt-4 rounded border border-[var(--gold)] bg-[#FAF8F3] p-4">
      <h3 className="text-lg font-semibold text-[var(--navy)]">Hotel quote review</h3>
      <p className="mt-3 font-semibold">{quote.name || rates?.name}</p><p>{quote.address || rates?.address}</p>
      <p>{quote.guestCount ?? guests} guest(s) · {quote.roomCount ?? rooms} room(s) · {Number.isFinite(nights) ? nights : "—"} night(s)</p>
      <p>Check in: {quote.checkIn ?? checkIn} · Check out: {quote.checkOut ?? checkOut}</p>
      <p>Check-in hours: {quote.checkInAfter ?? "Not supplied"} – {quote.checkInBefore ?? "Not supplied"} · Check out by {quote.checkOutBefore ?? "Not supplied"}</p>
      <p className="mt-3 font-semibold">Quoted total: {quote.total ?? "Not supplied"}</p>
      <p>Tax: {quote.tax ?? "Not supplied"} · Fees: {quote.fee ?? "Not supplied"}</p>
      <p>Due at property: {quote.dueAtProperty ?? "Not supplied"}</p>
      {quote.deposit && <p>Deposit: {quote.deposit}</p>}
      {quote.rates.map(rate => <div key={rate.id}>{renderRate(rate)}</div>)}
      <p className="mt-3 text-sm">Review the <a href="/private-booking/booking-terms" className="underline" target="_blank" rel="noreferrer">booking terms</a> and, where your rate is supplied by Booking.com, <a href="https://www.booking.com/content/terms.html" className="underline" target="_blank" rel="noreferrer">Booking.com terms</a>.</p>
      {quote.keyCollection && <p>Key collection: {quote.keyCollection}</p>}
      <p className="mt-4 text-sm">White Glove Itineraries · {testMode ? "Duffel test mode. No real hotel reservations." : "Hotel booking is awaiting Duffel go-live approval. This quote cannot be paid or reserved here yet."}</p>
      {testMode && quote.guestCount && quote.total && quote.rates.some(rate => rate.balanceAllowed && rate.paymentType === "pay_now") && <StayTestCheckout key={quote.id} quote={quote} />}
      <button type="button" onClick={() => setQuote(null)} className="min-h-11 underline">Back to room rates</button>
    </section>}
    {busy && <p role="status" className="mt-2">Checking availability…</p>}
    {message && <p role="alert" className="mt-2 text-sm text-red-800">{message}</p>}
  </div>;
}
