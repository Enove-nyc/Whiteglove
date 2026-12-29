"use client";

import { createThreeDSecureSession, DuffelCardForm, useDuffelCardFormActions } from "@duffel/components";
import Link from "next/link";
import BookingAssistant from "@/components/BookingAssistant";
import type { FlightOption } from "@/lib/duffel-flight-results";
import SaveTripItemButton from "@/components/SaveTripItemButton";
import { FormEvent, useEffect, useId, useMemo, useState } from "react";
import { passengerReadback, READBACK_COPY, readbackLang } from "@/lib/passenger-readback";

type Flight = FlightOption;
type Traveler = { firstName: string; lastName: string; email: string; bornOn: string; title: string; gender: string; phone: string; passportNumber: string; passportCountry: string; passportExpires: string };
type BookingDiagnostic = { cause: string; duffelStatus?: number; duffelError?: { code?: string; type?: string } };
type BookingResult = { status: "confirmed" | "pending" | "not_booked"; bookingReference?: string; orderId?: string; offerId?: string; requestId?: string; airline?: string; assistantReceipt?: string; manageUrl?: string; emailSent?: boolean; testMode?: boolean; totalAmount?: string; totalCurrency?: string; message?: string; itinerary?: string[]; diagnostic?: BookingDiagnostic };
const emptyTraveler: Traveler = { firstName: "", lastName: "", email: "", bornOn: "", title: "mr", gender: "m", phone: "", passportNumber: "", passportCountry: "", passportExpires: "" };
const regionCodes = "AF,AX,AL,DZ,AS,AD,AO,AI,AQ,AG,AR,AM,AW,AU,AT,AZ,BS,BH,BD,BB,BY,BE,BZ,BJ,BM,BT,BO,BQ,BA,BW,BV,BR,IO,BN,BG,BF,BI,CV,KH,CM,CA,KY,CF,TD,CL,CN,CX,CC,CO,KM,CG,CD,CK,CR,CI,HR,CU,CW,CY,CZ,DK,DJ,DM,DO,EC,EG,SV,GQ,ER,EE,SZ,ET,FK,FO,FJ,FI,FR,GF,PF,TF,GA,GM,GE,DE,GH,GI,GR,GL,GD,GP,GU,GT,GG,GN,GW,GY,HT,HM,VA,HN,HK,HU,IS,IN,ID,IR,IQ,IE,IM,IL,IT,JM,JP,JE,JO,KZ,KE,KI,KP,KR,KW,KG,LA,LV,LB,LS,LR,LY,LI,LT,LU,MO,MG,MW,MY,MV,ML,MT,MH,MQ,MR,MU,YT,MX,FM,MD,MC,MN,ME,MS,MA,MZ,MM,NA,NR,NP,NL,NC,NZ,NI,NE,NG,NU,NF,MK,MP,NO,OM,PK,PW,PS,PA,PG,PY,PE,PH,PN,PL,PT,PR,QA,RE,RO,RU,RW,BL,SH,KN,LC,MF,PM,VC,WS,SM,ST,SA,SN,RS,SC,SL,SG,SX,SK,SI,SB,SO,ZA,GS,SS,ES,LK,SD,SR,SJ,SE,CH,SY,TW,TJ,TZ,TH,TL,TG,TK,TO,TT,TN,TR,TM,TC,TV,UG,UA,AE,GB,US,UM,UY,UZ,VU,VE,VN,VG,VI,WF,EH,YE,ZM,ZW".split(",");
const maskDate = (value: string) => { const digits = value.replace(/\D/g, "").slice(0, 8); return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join("/"); };
const toIsoDate = (value: string) => { const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!match) return ""; const [, month, day, year] = match; const parsed = new Date(`${year}-${month}-${day}T12:00:00`); return Number.isNaN(parsed.getTime()) || parsed.getMonth() + 1 !== Number(month) || parsed.getDate() !== Number(day) ? "" : `${year}-${month}-${day}`; };
const countryCode = (value: string) => value.match(/\(([A-Z]{2})\)$/)?.[1] ?? value;
const TRAVELER_DRAFT = "whiteGloveTravelerDraft";
function travelerTyped(traveler?: Partial<Traveler> | null) {
  if (!traveler) return false;
  return [traveler.firstName, traveler.lastName, traveler.email, traveler.passportCountry, traveler.passportExpires].some((value) => Boolean(value && value.trim()));
}
function draftRows(rows: Traveler[]) {
  return rows.map(({ passportNumber: _passport, bornOn: _born, phone: _phone, ...rest }) => rest);
}
function clearTravelerDraft() {
  try { sessionStorage.removeItem(TRAVELER_DRAFT); } catch { /* storage can be blocked */ }
}
function readTravelerDraft(offerId: string): Traveler[] | null {
  try {
    const raw = sessionStorage.getItem(TRAVELER_DRAFT);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { offerId?: string; travelers?: Array<Partial<Traveler>> };
    if (parsed?.offerId !== offerId || !Array.isArray(parsed.travelers)) { clearTravelerDraft(); return null; }
    return parsed.travelers.map((row) => ({ ...emptyTraveler, ...row, passportNumber: "", bornOn: "", phone: "" }));
  } catch { return null; }
}
function writeTravelerDraft(offerId: string | undefined, rows: Traveler[]) {
  if (!offerId) return;
  try { sessionStorage.setItem(TRAVELER_DRAFT, JSON.stringify({ offerId, travelers: draftRows(rows) })); } catch { /* storage can be blocked */ }
}
function readableLocalTime(value?: string) {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!match) return value ?? "";
  const shown = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(shown);
}

export default function FlightReview({ backHref = "/admin/duffel", privateBooking = false, testMode = false }: { backHref?: string; privateBooking?: boolean; testMode?: boolean } = {}) {
  const [flight, setFlight] = useState<Flight | null>(null); const [checkedStorage, setCheckedStorage] = useState(false); const [travelers, setTravelers] = useState<Traveler[]>([emptyTraveler]); const [clientKey, setClientKey] = useState(""); const [message, setMessage] = useState(""); const [loading, setLoading] = useState(false); const [testResult, setTestResult] = useState<BookingResult | null>(null);
  useEffect(() => { const saved = sessionStorage.getItem("whiteGloveSelectedFlight"); queueMicrotask(() => { try { if (!saved) { setFlight(null); clearTravelerDraft(); return; } const selected = JSON.parse(saved) as Flight; const draft = readTravelerDraft(selected.id); setFlight(selected); setMessage(""); const count = Math.min(9, Math.max(1, selected.passengerCount ?? 1)); setTravelers((current) => Array.from({ length: count }, (_, index) => travelerTyped(current[index]) ? { ...current[index], passportNumber: current[index].passportNumber, bornOn: current[index].bornOn } : travelerTyped(draft?.[index]) ? draft![index] : { ...emptyTraveler })); } catch { setFlight(null); } finally { setCheckedStorage(true); } }); }, []);
  const countries = useMemo(() => { const display = new Intl.DisplayNames(["en"], { type: "region" }); return regionCodes.map((code) => `${display.of(code) ?? code} (${code})`).sort(); }, []);
  const change = (index: number, key: keyof Traveler, value: string) => setTravelers(current => { const next = current.map((traveler, i) => i === index ? { ...traveler, [key]: value } : traveler); writeTravelerDraft(flight?.id, next); return next; });
  function travelersFromForm(form: HTMLFormElement) { return travelers.map((traveler, index) => ({ ...traveler, bornOn: maskDate(form.querySelector<HTMLInputElement>(`[data-date="born-${index}"]`)?.value || traveler.bornOn), passportExpires: maskDate(form.querySelector<HTMLInputElement>(`[data-date="expires-${index}"]`)?.value || traveler.passportExpires) })); }
  async function continueToCardEntry(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setMessage(""); const entered = travelersFromForm(event.currentTarget); setTravelers(entered); for (const [index, traveler] of entered.entries()) {
    if (!toIsoDate(traveler.bornOn)) { setMessage(`Traveler ${index+1}: please enter date of birth as MM/DD/YYYY.`); return; }
    if ((traveler.passportNumber || traveler.passportCountry || traveler.passportExpires) && (!traveler.passportNumber || !traveler.passportCountry || !toIsoDate(traveler.passportExpires))) { setMessage(`Traveler ${index+1}: please complete all passport details together.`); return; }
  } if (testMode) { await bookTestFare(entered); return; } setLoading(true); try { const response = await fetch("/api/duffel/component-key", { method: "POST" }); const result = await response.json(); if (!response.ok) throw new Error(result.message ?? "Duffel could not open secure card entry."); setClientKey(result.clientKey); } catch (error) { setMessage(error instanceof Error ? error.message : "Duffel could not open secure card entry."); } finally { setLoading(false); } }
  async function bookTestFare(entered: Traveler[] = travelers) { setLoading(true); setMessage(""); try { const normalizedTravelers = entered.map(traveler => ({ ...traveler, bornOn: toIsoDate(traveler.bornOn), passportCountry: countryCode(traveler.passportCountry), passportExpires: traveler.passportExpires ? toIsoDate(traveler.passportExpires) : "" })); const response = await fetch("/api/flights/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offerId: flight!.id, travelers: normalizedTravelers }) }); const result = await response.json(); if (result.status === "pending" || result.status === "confirmed" || result.status === "not_booked") { clearTravelerDraft(); setTestResult(result); return; } throw new Error(result.message ?? "Could not confirm the test booking."); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not confirm the test booking."); } finally { setLoading(false); } }
  if (checkedStorage && !flight) return <section dir="ltr" className="mx-auto max-w-3xl px-5 py-24 sm:px-8"><h1 className="font-[family-name:var(--font-display)] text-4xl text-[var(--navy)]">Choose a flight first.</h1><Link href={backHref} className="mt-6 inline-block bg-[var(--navy)] px-5 py-3 text-xs font-bold uppercase tracking-[0.14em] text-white">Back to results</Link></section>;
  return <section dir="ltr" className="mx-auto max-w-3xl px-5 py-20 sm:px-8">{flight ? <><Link href={backHref} className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)]">← Back to flight results</Link><p className="mt-8 text-xs font-bold uppercase tracking-[0.18em] text-[var(--gold-ink)]">Flight review</p><h1 className="mt-4 font-[family-name:var(--font-display)] text-5xl text-[var(--navy)]">Your selected flight</h1><FlightCard flight={flight} />{!privateBooking && <div className="mt-4"><SaveTripItemButton item={{ id: `flight-${flight.id}`, name: `${flight.airline}: ${flight.route}`, address: `Flight selection · ${flight.departure || "date to be confirmed"}` }} label="Add to Route" /></div>}</> : <p className="text-stone-600">Loading the selected flight.</p>}{flight && !testResult && clientKey ? <DuffelCardCheckout flight={flight} travelers={travelers} clientKey={clientKey} privateBooking={privateBooking} onEdit={() => setClientKey("")} /> : !testResult ? <form onSubmit={continueToCardEntry} className="mt-8 grid gap-5 sm:grid-cols-2">{travelers.map((traveler,index) => <fieldset key={index} className="grid min-w-0 gap-5 rounded border border-[var(--gold-light)] p-[10px] sm:col-span-2 sm:grid-cols-2 sm:p-4"><legend className="px-2 font-semibold text-[var(--navy)]">Traveler {index+1} of {travelers.length}</legend><Input label="First name (as on passport)" value={traveler.firstName} onChange={(value) => change(index, "firstName", value)} /><Input label="Last name (as on passport)" value={traveler.lastName} onChange={(value) => change(index, "lastName", value)} /><Input label="Email" type="email" value={traveler.email} onChange={(value) => change(index, "email", value)} /><DateInput label="Date of birth" field={`born-${index}`} value={traveler.bornOn} onChange={(value) => change(index, "bornOn", value)} /><Select label="Title" value={traveler.title} onChange={(value) => change(index, "title", value)} options={[["mr", "Mr."], ["mrs", "Mrs."], ["ms", "Ms."], ["miss", "Miss"]]} /><Select label="Gender" value={traveler.gender} onChange={(value) => change(index, "gender", value)} options={[["m", "Male"], ["f", "Female"]]} /><Input label="Mobile number" type="tel" value={traveler.phone} onChange={(value) => change(index, "phone", value)} /><Input label="Passport number" value={traveler.passportNumber} onChange={(value) => change(index, "passportNumber", value)} required={false} /><CountryInput label="Passport issuing country" value={traveler.passportCountry} onChange={(value) => change(index, "passportCountry", value)} countries={countries} /><DateInput label="Passport expiry date" field={`expires-${index}`} value={traveler.passportExpires} onChange={(value) => change(index, "passportExpires", value)} required={false} /></fieldset>)}<p className="sm:col-span-2 text-xs leading-5 text-stone-500">Passport information is only needed when the airline requires it.</p><button disabled={loading || !flight} className="sm:col-span-2 bg-[var(--navy)] px-5 py-4 text-xs font-bold uppercase tracking-[0.14em] text-white disabled:opacity-60">{loading ? (testMode ? "Booking the test fare..." : "Opening secure card entry...") : (testMode ? "Book test fare" : "Continue to secure card entry")}</button></form> : null}{testResult && <section className="mt-8 border border-[var(--gold)] bg-[#FAF8F3] p-6" aria-live="polite"><h2 className="text-2xl text-[var(--navy)]">{testResult.status === "confirmed" ? "Test booking confirmed" : testResult.status === "not_booked" ? "Not booked" : "Booking needs confirmation"}</h2><p className="mt-3">{testResult.message ?? (testResult.bookingReference ? `Booking reference: ${testResult.bookingReference}` : "The test order was submitted.")}</p>{testResult.diagnostic && <p className="mt-2 text-sm">Diagnostic: {testResult.diagnostic.cause}{testResult.diagnostic.duffelStatus ? ` HTTP ${testResult.diagnostic.duffelStatus}` : ""}{testResult.diagnostic.duffelError?.code ? ` ${testResult.diagnostic.duffelError.code}` : ""}{testResult.diagnostic.duffelError?.type ? ` ${testResult.diagnostic.duffelError.type}` : ""}</p>}{testResult.totalAmount && <p>Total: {testResult.totalCurrency} {testResult.totalAmount}</p>}</section>}{message && !testResult && <div className="mt-6 border-l-2 border-[var(--gold)] bg-[#FAF8F3] p-5 text-sm leading-7 text-stone-700">{message}</div>}</section>;
}

function FlightCard({ flight }: { flight: Flight }) {
  return <div className="mt-8 border border-[var(--gold-light)] bg-[#FAF8F3] p-6">
    <p className="font-semibold text-[var(--navy)]">{flight.airline}</p>
    <p className="mt-2 text-stone-600">{flight.route}</p>
    {flight.slices?.map((slice, index) => <div key={index} className="mt-4 border-t border-stone-200 pt-3">
      <p className="font-semibold text-sm">Journey {index + 1}</p>
      {slice.segments.map((segment, n) => <div key={n} className="mt-2 text-sm">
        <p>{segment.origin} → {segment.destination} · {segment.airline} {segment.flightNumber}</p>
        <p>{readableLocalTime(segment.departingAt)} – {readableLocalTime(segment.arrivingAt)} (local times)</p>
        {segment.operatingCarrier && <p>Operated by {segment.operatingCarrier}</p>}
        <p>Included checked bags: {segment.checkedBags ?? "Not supplied"} · Carry-on: {segment.carryOnBags ?? "Not supplied"}</p>
      </div>)}
    </div>)}
    <p className="mt-4 text-sm">Refunds before departure: {flight.refundable === undefined ? "Check airline conditions" : flight.refundable ? "Allowed, fees may apply" : "Not allowed under fare rules"} · Changes: {flight.changeable === undefined ? "Check airline conditions" : flight.changeable ? "Allowed, fees may apply" : "Not allowed under fare rules"}.</p>
    <p className="mt-5 font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">{flight.totalCurrency} {flight.totalAmount}</p>
    <p className="text-sm text-stone-600">Search price for {flight.passengerCount ?? 1} traveler(s). Final card price is confirmed before payment.</p>
  </div>;
}
type FinalPrice = { amount: string; currency: string; expires: number; priceToken: string };
const bookingNotice = "Airline fare rules and conditions of carriage govern your booking. Your traveler information is processed by Duffel and the airline to arrange your flight.";

function DuffelCardCheckout({ flight, travelers, clientKey, privateBooking, onEdit }: { flight: Flight; travelers: Traveler[]; clientKey: string; privateBooking: boolean; onEdit: () => void }) {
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
    if (!cardId || !price || !confirmed || loading) return;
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
      // Definitive pre-submission refusals can be corrected by the traveler.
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
// Every field in the passport form shrinks inside its grid cell and uses 10px side padding on phones, so long values ("United States") are never cut off at 200% text.
function Input({ label, type = "text", value, onChange, required = true }: { label: string; type?: string; value: string; onChange: (value: string) => void; required?: boolean }) { return <label className="min-w-0 text-xs font-bold uppercase tracking-[0.1em] text-[var(--navy)]">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} className="mt-2 w-full min-w-0 border border-[var(--gold-light)] bg-white px-[10px] py-3 text-base font-normal normal-case tracking-normal text-stone-700 sm:px-4" /></label>; }
function DateInput({ label, value, onChange, required = true, field }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; field: string }) { // Narrow screens and large text: less padding around the box so "MM/DD/YYYY" is never cut off at 200% text (the passport and birth dates).
  return <label className="min-w-0 text-xs font-bold uppercase tracking-[0.1em] text-[var(--navy)]">{label}<input data-date={field} defaultValue={value} onChange={(event) => { const next = maskDate(event.target.value); event.target.value = next; onChange(next); }} placeholder="MM/DD/YYYY" inputMode="numeric" required={required} className="mt-2 w-full min-w-0 border border-[var(--gold-light)] bg-white px-[10px] py-3 text-base font-normal normal-case tracking-normal text-stone-700 tabular-nums sm:px-4" /></label>; }
function CountryInput({ label, value, onChange, countries }: { label: string; value: string; onChange: (value: string) => void; countries: string[] }) { const listId = useId(); return <label className="min-w-0 text-xs font-bold uppercase tracking-[0.1em] text-[var(--navy)]">{label}<input list={listId} value={value} onChange={(event) => onChange(event.target.value)} placeholder="Start typing a country" className="mt-2 w-full min-w-0 border border-[var(--gold-light)] bg-white px-[10px] py-3 text-base font-normal normal-case tracking-normal text-stone-700 sm:px-4" /><datalist id={listId}>{countries.map((country) => <option key={country} value={country} />)}</datalist></label>; }
function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[][] }) { return <label className="min-w-0 text-xs font-bold uppercase tracking-[0.1em] text-[var(--navy)]">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 w-full min-w-0 border border-[var(--gold-light)] bg-white px-[10px] py-3 text-base font-normal normal-case tracking-normal text-stone-700 sm:px-4">{options.map(([optionValue, text]) => <option key={optionValue} value={optionValue}>{text}</option>)}</select></label>; }

