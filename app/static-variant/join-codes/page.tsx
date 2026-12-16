import JoinView, { joinMetadata } from "@/components/page-views/JoinView";

// Prerendered twin of /join with personal codes on (WGI_TRAVELER_CODES=1) (lib/static-variants.ts).
export function generateMetadata() {
  return joinMetadata("itineraries");
}

export default function JoinVariantPage() {
  return <JoinView siteBrand="itineraries" codesOn={true} />;
}
