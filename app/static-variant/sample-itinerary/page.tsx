import SampleItineraryView, { sampleItineraryPageMetadata } from "@/components/page-views/SampleItineraryView";

// Prerendered twin of /sample-itinerary for signed-out visitors
// (lib/static-variants.ts). Tagged via cachedRead with planner-assumptions,
// border-crossings, db-content (and published-pages when DB is connected), so
// any admin edit retires the copy in D1 and falls back to Next.
export function generateMetadata() {
  return sampleItineraryPageMetadata("itineraries");
}

export default async function SampleItineraryVariantPage() {
  return <SampleItineraryView siteBrand="itineraries" />;
}
