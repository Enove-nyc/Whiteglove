import DiscoveryPhotoCredits from "@/components/DiscoveryPhotoCredits";
import ItineraryTemplateExplorer from "@/components/ItineraryTemplateExplorer";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { discoveryPhotos } from "@/data/discovery-photos.generated";
import type { TemplateCard } from "@/components/ItineraryTemplateExplorer";
import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";
import { pageMetadata } from "@/lib/seo";
import { BRAND_NAME } from "@/lib/site-brand-core";

export const metadata = pageMetadata({
    title: `Free itinerary templates — city breaks and multi-city trips | ${BRAND_NAME.itineraries}`,
    description: "Free customizable day-by-day travel itineraries for Paris, Italy, Switzerland, London, Barcelona and Lake Como. Copy a template and choose your own dates.",
    path: "/sample-itineraries",
    brand: "itineraries",
});

/** The index of public sample itineraries (data/sample-itineraries.ts). */
export default function SampleItinerariesPage() {
  const templates: TemplateCard[] = SAMPLE_ITINERARIES.map(sample => ({
    photo: discoveryPhotos.city[`${sample.city.toLowerCase().split(/,| & /)[0]}|${sample.country.toLowerCase()}`],
    href: `/sample-itineraries/${sample.slug}`, title: sample.title, city: sample.city, country: sample.country, summary: sample.summary,
    days: Math.max(1, Math.round((Date.parse(sample.itinerary.endDate) - Date.parse(sample.itinerary.startDate)) / 86_400_000) + 1),
  }));
  templates.unshift({ href: "/sample-itinerary", title: "A week on Lake Como", city: "Lake Como", country: "Italy", summary: "A relaxed family week with lake visits and time to explore.", days: 8, photo: discoveryPhotos.attraction["lake-como"] });
  return <main className="min-h-screen bg-[#faf9f6] text-[#15204A]"><Navbar brand="itineraries" />
    <section className="mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-14">
      <p className="text-xs font-bold uppercase tracking-widest text-[#795a26]">Find your starting point</p>
      <h1 className="mt-2 font-[family-name:var(--font-display)] text-4xl font-semibold sm:text-5xl">Itinerary templates</h1>
      <p className="mt-3 max-w-xl text-slate-600">Choose a destination and copy a ready-to-customize plan. Set your own dates or leave them undecided.</p>
      <ItineraryTemplateExplorer templates={templates} />
      <DiscoveryPhotoCredits photoIds={templates.flatMap(template => template.photo ? [template.photo.creditId] : [])} />
    </section><Footer brand="itineraries" /></main>;
}
