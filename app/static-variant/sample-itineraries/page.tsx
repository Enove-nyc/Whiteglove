import SampleItinerariesView, { sampleItinerariesMetadata } from "@/components/page-views/SampleItinerariesView";

// Prerendered twin of /sample-itineraries (lib/static-variants.ts).
export const metadata = sampleItinerariesMetadata;

export default function SampleItinerariesVariantPage() {
  return <SampleItinerariesView />;
}
