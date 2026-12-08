"use client";
import { useState } from "react";
import type { StayReview } from "@/lib/duffel-stay-review";

export default function StayTestCheckout({ quote }: { quote: StayReview }) {
  const [guests,setGuests]=useState(()=>Array.from({length:quote.guestCount??1},()=>({given_name:"",family_name:""})));
  const [email,setEmail]=useState("");
  const [phone,setPhone]=useState("");
  const [accepted,setAccepted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [pending,setPending]=useState(false);
  const [booking,setBooking]=useState<StayReview|null>(null);
  async function pay() {
    if(!accepted||busy||pending)return;
    setBusy(true);setMessage("");
    let submitted=false;
    try{
      submitted=true;
      const response=await fetch("/api/hotels/book",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({quoteId:quote.id,total:quote.total,guests,email,phone})});
      const data=await response.json();
      if(data.status==="confirmed"){setBooking(data.booking);return;}
      if(data.status==="not_booked"){submitted=false;const code=data.diagnostic?.duffelError?.code?` ${data.diagnostic.duffelError.code}`:"";throw Error(`${data.message??"Duffel did not book this stay."}${data.diagnostic?` (${data.diagnostic.cause}${data.diagnostic.duffelStatus?` HTTP ${data.diagnostic.duffelStatus}`:""}${code})`:""}`);}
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
    <p>Test booking only. No real room was reserved. Duffel takes the test total from the test balance.</p>
  </section>;
  return <section className="mt-5 border-t border-stone-300 pt-4">
    <h3 className="font-semibold text-lg">Test hotel checkout</h3>
    <p className="text-sm mt-2">This test booking is paid from the Duffel test balance. No card is taken.</p>
    <form className="mt-3 grid gap-3" onSubmit={event=>{event.preventDefault();void pay();}}>
      {guests.map((guest,i)=><fieldset key={i} className="grid gap-2 sm:grid-cols-2"><legend>Guest {i+1}</legend>
        <label>First name<input required className="block w-full border p-2" value={guest.given_name} onChange={e=>setGuests(rows=>rows.map((row,j)=>j===i?{...row,given_name:e.target.value}:row))}/></label>
        <label>Last name<input required className="block w-full border p-2" value={guest.family_name} onChange={e=>setGuests(rows=>rows.map((row,j)=>j===i?{...row,family_name:e.target.value}:row))}/></label>
      </fieldset>)}
      <label>Contact email<input required type="email" className="block w-full border p-2" value={email} onChange={e=>setEmail(e.target.value)}/></label>
      <label>International phone number<input required type="tel" className="block w-full border p-2" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
      <label className="flex gap-2"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>I accept the displayed rate, cancellation conditions and hotel policies for this test booking.</label>
      <button disabled={!accepted||busy||pending} className="min-h-11 bg-[var(--navy)] text-white p-3">Book test stay · {quote.total}</button>
    </form>
    {message&&<p role="status" className="mt-3 text-sm">{message}</p>}
  </section>;
}
