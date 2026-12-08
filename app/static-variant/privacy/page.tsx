import PrivacyView, { privacyMetadata } from "@/components/page-views/PrivacyView";

// Prerendered twin of /privacy for signed-out visitors (lib/static-variants.ts).
export function generateMetadata() {
  return privacyMetadata("itineraries");
}

export default function PrivacyVariantPage() {
  return <PrivacyView brand="itineraries" />;
}
