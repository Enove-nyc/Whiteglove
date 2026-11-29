import Link from "next/link";
import { searchHref } from "@/lib/travel-tabs";
import { notFound } from "next/navigation";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import SampleShareButton from "@/components/SampleShareButton";
import SampleCopyButton from "@/components/SampleCopyButton";
import StructuredData from "@/components/StructuredData";
import { SAMPLE_ITINERARIES, sampleBySlug } from "@/data/sample-itineraries";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";
import { BRAND_NAME } from "@/lib/site-brand-core";
import { breadcrumbs } from "@/lib/structured-data";

/**
 * One public sample itinerary (owner, 19 November 2026). The days are written
 * out as ordinary text, so a search engine reads the whole plan, and the trip
 * can be copied into the planner or booked through the partners beside it.
 * See data/sample-itineraries.ts for what is and is not named, and why.
 */
export function generateStaticParams() {
  return SAMPLE_ITINERARIES.map((sample) => ({ slug: sample.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const sample = sampleBySlug((await params).slug);
  if (!sample) return {};
  const brand = await currentBrand();
  return pageMetadata({
    title: `${sample.title} — a day-by-day itinerary | ${BRAND_NAME[brand]}`,
    description: `${sample.summary} A free sample itinerary you can copy into your own planner and change.`,
    path: `/sample-itineraries/${sample.slug}`,
    brand,
  });
}

const time = (value?: string) => value ?? "";
const length = (minutes?: number) => {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
};

function partner(product: string, slug: string, extra: Record<string, string>) {
  const query = new URLSearchParams({ product, page: `/sample-itineraries/${slug}`, placement: "sample-itinerary", ...extra });
  return `/go?${query.toString()}`;
}

export default async function SampleItineraryPage({ params }: { params: Promise<{ slug: string }> }) {
  const sample = sampleBySlug((await params).slug);
  if (!sample) notFound();
  const { itinerary } = sample;
  const dates = Array.from(new Set(itinerary.activities.map((stop) => stop.date))).sort();
  const nights = Math.round((Date.parse(itinerary.endDate) - Date.parse(itinerary.startDate)) / 86_400_000);
  const stayAreas = sample.stayAreas ?? [sample.stayArea];
  const related = SAMPLE_ITINERARIES.filter(other => other.slug !== sample.slug && other.country === sample.country).slice(0, 3);

  const linkButton =
    "inline-flex min-h-11 items-center justify-center rounded-lg border border-[#D9D2C4] bg-white px-4 text-sm font-semibold text-[var(--navy)] transition hover:border-[var(--navy)]";

  return (
    <main className="min-h-screen bg-[var(--cream)] text-[var(--ink)]">
      <Navbar />
      <StructuredData
        data={breadcrumbs([
          { name: "Sample itineraries", path: "/sample-itineraries" },
          { name: sample.title, path: `/sample-itineraries/${sample.slug}` },
        ])}
      />
      <article className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start"><div className="rounded-2xl bg-[#e9edf5] p-5 sm:p-8">
        <p className="text-sm">
          <Link href="/sample-itineraries" className="font-semibold text-[var(--navy)] underline underline-offset-4">Sample itineraries</Link>
          <span className="text-stone-500"> · {sample.city}, {sample.country}</span>
        </p>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[clamp(2rem,6vw,3.2rem)] leading-[1.05] text-[var(--navy-deep)]">{sample.title}</h1>
        <p className="mt-3 text-base leading-7 text-stone-700">{sample.intro}</p>
        <p className="mt-3 text-sm font-semibold text-[var(--navy)]">{dates.length} planned days · {nights} nights · Editable template</p>

        <SampleShareButton path={`/sample-itineraries/${sample.slug}`} title={sample.title} />
        </div><section id="customize" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-xl font-bold text-[var(--navy)]">Make this trip your own</h2><p className="mb-4 mt-2 text-sm text-slate-600">Copy the plan and edit each day in your itinerary planner.</p><SampleCopyButton itinerary={itinerary} templatePath={`/sample-itineraries/${sample.slug}`} /></section></div>

        <section aria-labelledby="book-heading" className="mt-8 rounded-2xl border border-[#E6DCC8] bg-white p-5">
          <h2 id="book-heading" className="text-lg font-semibold text-[var(--navy)]">Book this trip</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Link href={searchHref("flights", { to: sample.airport })} className={linkButton}>Flights to {sample.city}</Link>
            {stayAreas.map(area => <a key={area} href={partner("hotel", sample.slug, { destination: area })} target="_blank" rel="noopener sponsored" className={linkButton}>Hotels in {area.split(",")[0]}</a>)}
            <a href={partner("activity", sample.slug, { destination: sample.city })} target="_blank" rel="noopener sponsored" className={linkButton}>Tours and tickets</a>
          </div>
        </section>

        {itinerary.lodging.length > 0 && (
          <section aria-labelledby="stay-heading" className="mt-10">
            <h2 id="stay-heading" className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">Where to stay</h2>
            <ul className="mt-3 space-y-2 text-sm text-stone-700">{itinerary.lodging.map((stay, index) => {
              const nights = Math.round((Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000);
              return <li key={stay.id}><strong className="text-[var(--navy)]">{stayAreas[index] ?? stay.address ?? stay.name}</strong> — {nights} {nights === 1 ? "night" : "nights"}</li>;
            })}</ul>
          </section>
        )}

        <section aria-labelledby="days-heading" className="mt-10">
          <h2 id="days-heading" className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">Day by day</h2>
          <nav aria-label="Jump to a day" className="mt-4 flex gap-2 overflow-x-auto pb-2">{dates.map((date,i)=><a key={date} href={`#template-day-${i+1}`} className="flex min-h-11 shrink-0 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold">Day {i+1}</a>)}</nav>
          <ol className="mt-4 space-y-6">
            {dates.map((date, index) => {
              const day = itinerary.activities.filter((stop) => stop.date === date).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
              return (
                <li id={`template-day-${index+1}`} key={date} className="scroll-mt-28 rounded-2xl border border-[#E6DCC8] bg-white p-5">
                  <h3 className="font-[family-name:var(--font-display)] text-xl text-[var(--navy-deep)]">
                    Day {index + 1}
                  </h3>
                  <ul className="mt-3 divide-y divide-[#EDE6D8]">
                    {day.map((stop) => (
                      <li key={stop.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 py-3">
                        <span className="pt-0.5 text-sm font-semibold tabular-nums text-[var(--gold-ink)]">{time(stop.startTime)}</span>
                        <span>
                          <span className="block font-semibold text-[var(--navy)]">{stop.name}</span>
                          <span className="block text-xs text-stone-500">{[stop.address, length(stop.durationMins)].filter(Boolean).join(" · ")}</span>
                          {stop.notes ? <span className="mt-1 block text-sm leading-6 text-stone-700">{stop.notes}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="mt-10 rounded-2xl bg-[#15204A] p-5 text-white"><h2 className="text-xl font-bold">Ready to make it yours?</h2><a href="#customize" className="mt-3 inline-flex min-h-12 items-center rounded-xl bg-white px-5 font-semibold text-[#15204A]">Customize this itinerary ↑</a></div>
        {sample.sources && <section className="mt-8"><h2 className="font-semibold text-[var(--navy)]">Useful travel information</h2><ul className="mt-2 space-y-2 text-sm">{sample.sources.map(source => <li key={source.href}><a href={source.href} target="_blank" rel="noreferrer" className="underline">{source.label} ↗</a></li>)}</ul></section>}
        <section className="mt-8"><h2 className="font-semibold text-[var(--navy)]">More itineraries</h2><ul className="mt-2 space-y-2 text-sm">{related.map(other => <li key={other.slug}><Link href={`/sample-itineraries/${other.slug}`} className="underline">{other.title}</Link></li>)}<li><Link href="/sample-itineraries" className="underline">Browse all itinerary templates →</Link></li></ul></section>
      </article>
      <Footer />
    </main>
  );
}
