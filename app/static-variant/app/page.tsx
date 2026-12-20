import AppHomeView, { appHomeMetadata } from "@/components/page-views/AppHomeView";

// Prerendered twin of /app for somebody who is not signed in and has no remembered trip
// (lib/static-variants.ts): the Welcome screen the Android app opens on.
export function generateMetadata() {
  return appHomeMetadata("itineraries");
}

export default function AppHomeVariantPage() {
  return <AppHomeView itineraries />;
}
