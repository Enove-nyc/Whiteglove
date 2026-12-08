import { cookies, headers } from "next/headers";
import Link from "next/link";
import AdminDuffelStays from "@/components/AdminDuffelStays";
import BookingPartnerNotice from "@/components/BookingPartnerNotice";
import { canUseDuffelOnBookingHost } from "@/lib/duffel-public";
import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";
export const dynamic = "force-dynamic";
export default async function PrivateHotels() {
  const requestHeaders = await headers();
  const token = inspectConfiguredDuffelToken(requestHeaders);
  const open = await canUseDuffelOnBookingHost({ headers: requestHeaders, cookies: await cookies() });
  if (!open) return <section><h1 className="mt-4 text-3xl font-semibold text-[var(--navy)]">Hotel search</h1><BookingPartnerNotice /></section>;
  return <section>
    <Link href="/private-booking" className="text-sm underline">← Flight search</Link>
    <h1 className="mt-4 text-3xl font-semibold text-[var(--navy)]">Hotel search and quote preview</h1>
    <p className="my-4 text-stone-700">{token.kind === "test" ? "Test mode: sample accommodation only." : "Hotel booking is awaiting Duffel go-live approval. Search rooms and review pricing here."}</p>
    {token.ready ? <AdminDuffelStays privateBooking /> : <p>Hotel search is unavailable.</p>}
  </section>;
}
