import TermsView, { termsMetadata } from "@/components/page-views/TermsView";

// Prerendered twin of /terms for signed-out visitors (lib/static-variants.ts).
export function generateMetadata() {
  return termsMetadata("itineraries");
}

export default function TermsVariantPage() {
  return <TermsView brand="itineraries" />;
}
