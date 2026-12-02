"use client";
import { useState } from "react";
import { createThreeDSecureSession, DuffelCardForm, useDuffelCardFormActions } from "@duffel/components";
import type { StayReview } from "@/lib/duffel-stay-review";

export default function StayTestCheckout({ quote }: { quote: StayReview }) {
  const {ref,createCardForTemporaryUse}=useDuffelCardFormActions();
  const [guests,setGuests]=useState(()=>Array.from({length:quote.guestCount??1},()=>({given_name:"",family_name:""})));
  const [email,setEmail]=useState("");
  const [phone,setPhone]=useState("");
  const [clientKey,setClientKey]=useState("");
  const [card,setCard]=useState("");
  const [accepted,setAccepted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [pending,setPending]=useState(false);
  const [booking,setBooking]=useState<StayReview|null>(null);
  async function start() {
    setBusy(true);setMessage("");
    try {
      const response=await fetch("/api/duffel/component-key",{method:"POST"});
      const data=await response.json();
      if(!response.ok)throw Error(data.message);
      setClientKey(data.clientKey);
    }catch(e){setMessage(e instanceof Error?e.message:"Unable to open test card form.");}
    finally{setBusy(false);}
  }
  async function pay() {
    if(!accepted||!card||busy||pending)return;
    setBusy(true);setMessage("");
    let submitted=false;
    try{
      const session=await createThreeDSecureSession(clientKey,card,quote.id,[],true);
      if(session.status!=="ready_for_payment")throw Error("The test card verification did not complete.");
      submitted=true;
      const response=await fetch("/api/hotels/book",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({quoteId:quote.id,total:quote.total,threeDSecureSessionId:session.id,guests,email,phone})});
      const data=await response.json();
      if(data.status==="confirmed"){setBooking(data.booking);return;}
      if(data.status==="pending"){setPending(true);setMessage(data.message);return;}
      submitted=false;
      throw Error(data.message??"Test booking failed.");
    }catch(e){if(submitted)setPending(true);setMessage(submitted?"Test booking outcome unknown. Check Duffel before retrying.":e instanceof Error?e.message:"Test booking failed.");}
    finally{setBusy(false);}
  }
  if(booking)return <section className="mt-5 border-t border-stone-300 pt-4 space-y-2" aria-live="polite">
    <h3 className="font-semibold text-lg">Test hotel booking confirmed</h3>
    <p>Reference: {booking.bookingReference ?? booking.id}</p><p>Confirmed at: {booking.confirmedAt ?? "Not returned"}</p>
    <p>{booking.name} · {booking.address}</p><p>{booking.guestCount??quote.guestCount} guests · {booking.roomCount??quote.roomCount} rooms · {quote.checkIn} to {quote.checkOut}</p>
    <p>Check-in: {booking.checkInAfter??quote.checkInAfter} · Check-out by {booking.checkOutBefore??quote.checkOutBefore}</p>
    <p>Total: {booking.total??quote.total} · Taxes: {booking.tax??quote.tax??"Not supplied"} · Fees: {booking.fee??quote.fee??"Not supplied"}</p>
    <p>Due at accommodation: {booking.dueAtProperty??quote.dueAtProperty??"Not supplied"}</p>
    {booking.keyCollection&&<p>Key collection: {booking.keyCollection}</p>}
    <p>Test booking only. No real room or payment was reserved.</p>
  </section>;
  return <section className="mt-5 border-t border-stone-300 pt-4">
    <h3 className="font-semibold text-lg">Test hotel checkout</h3>
    <p className="text-sm mt-2">Use Duffel test guest details and test cards only.</p>
    {!clientKey?<form className="mt-3 grid gap-3" onSubmit={event=>{event.preventDefault();void start();}}>
      {guests.map((guest,i)=><fieldset key={i} className="grid gap-2 sm:grid-cols-2"><legend>Guest {i+1}</legend>
        <label>First name<input required className="block w-full border p-2" value={guest.given_name} onChange={e=>setGuests(rows=>rows.map((row,j)=>j===i?{...row,given_name:e.target.value}:row))}/></label>
        <label>Last name<input required className="block w-full border p-2" value={guest.family_name} onChange={e=>setGuests(rows=>rows.map((row,j)=>j===i?{...row,family_name:e.target.value}:row))}/></label>
      </fieldset>)}
      <label>Contact email<input required type="email" className="block w-full border p-2" value={email} onChange={e=>setEmail(e.target.value)}/></label>
      <label>International phone number<input required type="tel" className="block w-full border p-2" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
      <button disabled={busy} className="min-h-11 bg-[var(--navy)] text-white p-3">Continue to test card</button>
    </form>:<><div className="mt-3 border p-3"><DuffelCardForm ref={ref} clientKey={clientKey} intent="to-create-card-for-temporary-use" onCreateCardForTemporaryUseSuccess={c=>setCard(c.id)} onCreateCardForTemporaryUseFailure={e=>{setCard("");setMessage(e.message);}}/></div>
      <button type="button" disabled={busy||pending} onClick={createCardForTemporaryUse} className="mt-3 border p-3">Verify test card</button>
      {card&&!pending&&<><label className="mt-3 flex gap-2"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>I accept the displayed rate, cancellation conditions and hotel policies for this test booking.</label><button disabled={!accepted||busy} onClick={()=>void pay()} className="mt-3 bg-[var(--navy)] text-white p-3">Submit test booking · {quote.total}</button></>}
    </>}
    {message&&<p role="status" className="mt-3 text-sm">{message}</p>}
  </section>;
}
