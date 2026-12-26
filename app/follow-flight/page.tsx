import Link from "next/link";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";
import { BRAND_NAME } from "@/lib/site-brand-core";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const name = BRAND_NAME[await currentBrand()];
  return pageMetadata({
    title: `Follow a flight | ${name}`,
    description: "A shared view of a flight's scheduled times.",
    path: "/follow-flight",
    noIndex: true,
  });
}

function clean(value: string | string[] | undefined, max = 80) {
  const text = Array.isArray(value) ? value[0] ?? "" : value ?? "";
  return text.replace(/[<>]/g, "").trim().slice(0, max);
}

/** Share-link view of a flight. Uses the schedule times in the link. No live flight-status provider. */
export default async function FollowFlightPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const flight = clean(params.flight, 40);
  const from = clean(params.from, 80);
  const to = clean(params.to, 80);
  const depart = clean(params.depart, 40);
  const arrive = clean(params.arrive, 40);
  return (
    <main className="mx-auto min-h-dvh max-w-lg px-5 py-8 text-[var(--navy)]">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">Follow a flight</p>
      <h1 className="mt-2 text-2xl font-bold">{flight || "Flight"}</h1>
      <p className="mt-3 text-sm leading-6 text-stone-600">This page shows the scheduled times that were shared. It does not use a live flight-status service.</p>
      <dl className="mt-5 space-y-3 rounded-xl border border-[var(--gold-light)] bg-white p-4 text-sm">
        {from && <div><dt className="text-xs uppercase tracking-wide text-stone-500">From</dt><dd className="font-semibold">{from}</dd></div>}
        {to && <div><dt className="text-xs uppercase tracking-wide text-stone-500">To</dt><dd className="font-semibold">{to}</dd></div>}
        {depart && <div><dt className="text-xs uppercase tracking-wide text-stone-500">Scheduled departure</dt><dd className="font-semibold">{depart}</dd></div>}
        {arrive && <div><dt className="text-xs uppercase tracking-wide text-stone-500">Scheduled arrival</dt><dd className="font-semibold">{arrive}</dd></div>}
        {!flight && !depart && <p>No flight schedule was included in this link.</p>}
      </dl>
      <p className="mt-6 text-sm"><Link href="/" className="font-semibold underline">White Glove Itineraries</Link></p>
    </main>
  );
}
