import Link from "next/link";
export default function BookingSupport() {
  return <div className="mt-8 border-t border-[var(--gold-light)] pt-5 text-sm leading-6 text-stone-700">
    <p className="font-semibold">White Glove Travel, LLC · White Glove Itineraries</p>
    {process.env.PRIVATE_BOOKING_BUSINESS_ADDRESS && <p>{process.env.PRIVATE_BOOKING_BUSINESS_ADDRESS}</p>}
    <p>Need to change or cancel a booking, request a refund, or check a pending reservation? Contact <a className="underline" href="mailto:contact@whitegloveitineraries.com">contact@whitegloveitineraries.com</a> with your booking reference. Refunds and changes follow the airline or property terms.</p>
    <p className="mt-2"><a className="underline" href="https://www.whitegloveitineraries.com/privacy">Privacy policy</a> · <Link className="underline" href="/private-booking/booking-terms">Booking terms</Link></p>
  </div>;
}
