import SampleItineraryView, { sampleItineraryPageMetadata } from "@/components/page-views/SampleItineraryView";
import { currentBrand } from "@/lib/site-brand";

// The page itself. A signed-out visitor with no query string (or ?lang= only)
// is sent to its prerendered twin first (lib/static-variants.ts); this runs for
// everybody else, and whenever an admin edit marks planner-assumptions,
// border-crossings or published-pages in D1. The markup is in the shared view.
export async function generateMetadata() {
  return sampleItineraryPageMetadata(await currentBrand());
}

export default async function SampleItineraryPage() {
  return <SampleItineraryView siteBrand={await currentBrand()} />;
}
