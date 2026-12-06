import { headers } from "next/headers";
import Link from "next/link";
import { DUFFEL_API_ORIGIN, duffelApiHeaders } from "@/lib/duffel-api";
import { verifyFlightManageToken } from "@/lib/duffel-manage-link";
import { duffelBearer } from "@/lib/duffel-token";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage my booking | White Glove Itineraries", referrer: "no-referrer" as const };

type Order = {
  booking_reference: string;
  owner?: { name?: string };
  cancelled_at?: string | null;
  slices?: Array<{ segments?: Array<{
    origin?: { iata_code?: string };
    destination?: { iata_code?: string };
    departing_at?: string;
    arriving_at?: string;
    marketing_carrier?: { iata_code?: string };
    marketing_carrier_flight_number?: string;
  }> }>;
  payment_status?: { awaiting_payment?: boolean };
  conditions?: { refund_before_departure?: { allowed?: boolean; penalty_amount?: string; penalty_currency?: string } };
};

function supportLink(subject: string, reference?: string) {
  const body = reference ? "Booking reference: " + reference + "\n\nRequest details:\n" : "";
  return "mailto:contact@whitegloveitineraries.com?" + new URLSearchParams({ subject, body }).toString().replace(/\+/g, "%20");
}

export default async function ManageBooking({ searchParams }: { searchParams: Promise<{ booking?: string }> }) {
  const { booking } = await searchParams;
  const access = duffelBearer(await headers());
  const orderId = access.ok ? await verifyFlightManageToken(booking, access.kind) : null;
  let order: Order | undefined;
  if (access.ok && orderId) {
    order = await fetch(DUFFEL_API_ORIGIN + "/air/orders/" + orderId, {
      headers: duffelApiHeaders(access.token),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    }).then(async response => response.ok ? (await response.json()).data as Order : undefined).catch(() => undefined);
  }
  if (!order?.booking_reference) order = undefined;
  const status = order?.cancelled_at ? "Cancelled" : order?.payment_status?.awaiting_payment ? "Awaiting payment" : "Confirmed";
  const segments = (order?.slices ?? []).flatMap(slice => (slice.segments ?? []).map(segment =>
    [`${segment.marketing_carrier?.iata_code ?? ""}${segment.marketing_carrier_flight_number ?? ""}`,
      `${segment.origin?.iata_code ?? ""} → ${segment.destination?.iata_code ?? ""}`,
      segment.departing_at, segment.arriving_at].filter(Boolean).join(" · ")));
  const summary = order && ["White Glove Itineraries flight summary", "Booking reference: " + order.booking_reference,
    "Status: " + status, ...(order.owner?.name ? ["Airline: " + order.owner.name] : []), ...segments].join("\n");
  const refund = order?.conditions?.refund_before_departure;
  return <section className="space-y-5">
    <Link href="/private-booking" className="underline">Back to booking</Link>
    <h1 className="text-4xl text-[var(--navy)]">Manage my booking</h1>
    {order ? <>
      <dl className="space-y-3 rounded-lg border border-[var(--gold-light)] p-5">
        <div><dt>Booking reference</dt><dd className="font-semibold">{order.booking_reference}</dd></div>
        {order.owner?.name && <div><dt>Airline</dt><dd>{order.owner.name}</dd></div>}
        <div><dt>Status</dt><dd>{status}</dd></div>
        {refund?.allowed === true && <div><dt>Refund before departure</dt><dd>Allowed under the fare rules{refund.penalty_amount && refund.penalty_currency ? " with a " + refund.penalty_currency + " " + refund.penalty_amount + " penalty" : ""}. Contact us for a current quote.</dd></div>}
      </dl>
      {segments.length > 0 && <ul className="space-y-2">{segments.map((segment, i) => <li key={i}>{segment}</li>)}</ul>}
      {summary && <a className="inline-block underline" href={"data:text/plain;charset=utf-8," + encodeURIComponent(summary)} download="white-glove-flight-summary.txt">Download flight summary</a>}
      {access.ok && access.kind === "test" ? <p>Test booking</p> : <div className="flex flex-wrap gap-5">
        <a className="underline" href={supportLink("Flight change request", order.booking_reference)}>Request a change by email</a>
        <a className="underline" href={supportLink("Flight cancellation or refund request", order.booking_reference)}>Request a cancellation or refund by email</a>
      </div>}
    </> : <>
      <p>{orderId ? "Flight status is temporarily unavailable. Try again or contact support." : "Open the Manage my booking link from your flight confirmation. If you need help with an older booking, include your airline booking reference when you contact us."}</p>
      <a className="underline" href={supportLink("Flight booking support")}>Email booking support</a>
    </>}
  </section>;
}
