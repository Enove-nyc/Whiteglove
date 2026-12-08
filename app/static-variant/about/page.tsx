import AboutView, { aboutMetadata } from "@/components/page-views/AboutView";

// Prerendered twin of /about for signed-out visitors (lib/static-variants.ts).
export function generateMetadata() {
  return aboutMetadata("itineraries");
}

export default function AboutVariantPage() {
  return <AboutView siteBrand="itineraries" />;
}
