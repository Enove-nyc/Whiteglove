import ContactView, { contactMetadata } from "@/components/page-views/ContactView";

// Prerendered twin of /contact for signed-out visitors (lib/static-variants.ts).
export function generateMetadata() {
  return contactMetadata("itineraries");
}

export default function ContactVariantPage() {
  return <ContactView brand="itineraries" />;
}
