import SampleItinerariesView, { sampleItinerariesMetadata } from "@/components/page-views/SampleItinerariesView";

// The page itself. A visitor with no query string (or ?lang= only) and no
// cookie is sent to its prerendered twin first (lib/static-variants.ts); this
// runs for everybody else. The markup is in the shared view.
export const metadata = sampleItinerariesMetadata;

export default function SampleItinerariesPage() {
  return <SampleItinerariesView />;
}
