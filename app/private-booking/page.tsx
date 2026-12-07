import { cookies, headers } from "next/headers";
import Link from "next/link";
import BookingSearch from "@/components/BookingSearch";
import BookingPartnerNotice from "@/components/BookingPartnerNotice";
import { duffelPublicBookingEnabled } from "@/lib/duffel-public";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";
import { bookingAccessKind } from "@/lib/private-booking";

export const dynamic = "force-dynamic";

export default async function PrivateBooking() {
  const requestHeaders = await headers();
  const token = inspectConfiguredDuffelToken(requestHeaders);
  // Only the owner's own session sees the Duffel search until Avraham opens it.
  const open = duffelPublicBookingEnabled() || (await bookingAccessKind({ headers: requestHeaders, cookies: await cookies() })) === "owner";
  if (!open) {
    return (
      <section>
        <h1 className="font-[family-name:var(--font-display)] text-4xl text-[var(--navy)]">Book a flight</h1>
        <BookingPartnerNotice />
      </section>
    );
  }
  return (
    <section>
      <h1 className="font-[family-name:var(--font-display)] text-4xl text-[var(--navy)]">Book a flight</h1>
      <Link href="/private-booking/hotels" className="mt-4 inline-flex min-h-11 items-center rounded border border-[var(--gold)] px-4 font-semibold">Hotel search &amp; quote preview</Link>
      <Link href="/private-booking/manage" className="ml-4 inline-flex min-h-11 items-center underline">Manage my booking</Link>
      {token.kind === "test" && <p className="mt-4">Test mode uses sample flights and test cards.</p>}
      {token.ready ? <BookingSearch only="flights" reviewHref="/private-booking/review" /> :
        <p className="mt-4">Flight booking is currently unavailable.</p>}
    </section>
  );
}
