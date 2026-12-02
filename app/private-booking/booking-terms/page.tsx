import Link from "next/link";
export default function BookingTerms() {
  return <article className="max-w-3xl space-y-5 text-sm leading-7 text-stone-700">
    <Link href="/private-booking" className="underline">← Booking search</Link>
    <h1 className="text-3xl font-semibold text-[var(--navy)]">Booking information and terms</h1>
    <p>White Glove Travel, LLC, doing business as White Glove Itineraries, arranges bookings through Duffel and participating travel suppliers.</p>
    <h2 className="text-lg font-semibold">Prices and payment</h2>
    <p>Your reservation is subject to availability. Review the final price, currency, flight or hotel details, and any charges due at the accommodation before authorizing payment. Duffel securely collects card details for payment to the travel supplier.</p>
    <h2 className="text-lg font-semibold">Changes, cancellations and refunds</h2>
    <p>Booking rules and conditions of carriage or property terms apply to your purchase. Refund eligibility and any change or cancellation fees depend on the selected fare or rate and applicable law. Contact booking support before submitting duplicate requests or making a change.</p>
    <h2 className="text-lg font-semibold">Traveler information</h2>
    <p>The names, contact details, and identity information you provide for booking are shared with Duffel and the relevant travel supplier to arrange and service reservations. Card number and security code are entered directly into Duffel’s payment component. You are responsible for supplying accurate details and checking passport, visa and entry requirements.</p>
    <p><a className="underline" href="https://duffel.com/privacy-policy" target="_blank" rel="noreferrer">Duffel privacy policy</a> · <a className="underline" href="https://www.whitegloveitineraries.com/privacy">White Glove privacy policy</a></p>
    <h2 className="text-lg font-semibold">Booking support</h2>
    <p>For a confirmed or pending reservation, email <a className="underline" href="mailto:contact@whitegloveitineraries.com">contact@whitegloveitineraries.com</a> with the reference. If a payment or reservation outcome is uncertain, wait for confirmation before attempting to book again.</p>
  </article>;
}
