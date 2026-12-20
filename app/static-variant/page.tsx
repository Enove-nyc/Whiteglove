import ItinerariesHomeView, { itinerariesHomeMetadata } from "@/components/page-views/ItinerariesHomeView";

// Prerendered twin of the itineraries front door for signed-out visitors with no
// query string (lib/static-variants.ts).
export function generateMetadata() {
  return itinerariesHomeMetadata();
}

export default function HomeVariantPage() {
  return <ItinerariesHomeView />;
}
