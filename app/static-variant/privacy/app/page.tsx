import PrivacyView, { privacyMetadata } from "@/components/page-views/PrivacyView";

// Prerendered in-app copy of /privacy?app=1 for signed-out visitors
// (lib/static-variants.ts). Same PrivacyView as the page, with the app header
// and without the site navbar and footer.
export function generateMetadata() {
  return privacyMetadata("itineraries");
}

export default function PrivacyAppVariantPage() {
  return <PrivacyView brand="itineraries" inApp />;
}
