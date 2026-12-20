import SampleItineraryDetailView, { sampleItineraryMetadata } from "@/components/page-views/SampleItineraryDetailView";
import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";

// Prerendered twins of /sample-itineraries/<slug>, one per sample (lib/static-variants.ts).
export const dynamicParams = false;

export function generateStaticParams() {
  return SAMPLE_ITINERARIES.map((sample) => ({ slug: sample.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return sampleItineraryMetadata((await params).slug, "itineraries");
}

export default async function SampleItineraryVariantPage({ params }: { params: Promise<{ slug: string }> }) {
  return <SampleItineraryDetailView slug={(await params).slug} />;
}
