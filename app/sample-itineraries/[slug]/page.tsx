import SampleItineraryDetailView, { sampleItineraryMetadata } from "@/components/page-views/SampleItineraryDetailView";
import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";
import { currentBrand } from "@/lib/site-brand";

/**
 * One public sample itinerary (owner, 19 November 2026). The markup is in
 * components/page-views/SampleItineraryDetailView.tsx, shared with the
 * prerendered twin (lib/static-variants.ts) that a signed-out visitor with no
 * query string (or ?lang= only) is given first; this runs for everybody else.
 */
export function generateStaticParams() {
  return SAMPLE_ITINERARIES.map((sample) => ({ slug: sample.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return sampleItineraryMetadata((await params).slug, await currentBrand());
}

export default async function SampleItineraryPage({ params }: { params: Promise<{ slug: string }> }) {
  return <SampleItineraryDetailView slug={(await params).slug} />;
}
