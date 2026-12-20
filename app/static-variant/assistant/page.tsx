import AssistantView, { assistantMetadata } from "@/components/page-views/AssistantView";

// Prerendered twin of /assistant for signed-out visitors (lib/static-variants.ts).
export function generateMetadata() {
  return assistantMetadata("itineraries");
}

export default function AssistantVariantPage() {
  return <AssistantView brand="itineraries" />;
}
