import { PARTNER_FLIGHTS_HREF } from "@/lib/duffel-public";

/** Shown on the booking host to anyone Duffel booking is not open to yet. */
export default function BookingPartnerNotice() {
  return (
    <div role="status" className="mt-6 rounded-lg border border-[var(--gold-light)] bg-white p-5">
      <p className="font-semibold text-[var(--navy)]">Flight booking on this page is not open to the public.</p>
      <p className="mt-2 text-stone-700">
        We compare flights through our booking partners, who take the reservation and payment on their own sites.
      </p>
      <a href={PARTNER_FLIGHTS_HREF} className="mt-4 inline-flex min-h-11 items-center rounded bg-[var(--navy)] px-4 font-semibold text-white">
        Compare flights with our partners
      </a>
    </div>
  );
}
