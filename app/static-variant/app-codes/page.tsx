import AppHomeView, { appHomeMetadata } from "@/components/page-views/AppHomeView";

// Prerendered twin of /app for somebody who is not signed in and has no remembered
// trip, on a deployment with personal traveler codes on (WGI_TRAVELER_CODES=1,
// lib/static-variants.ts): the Welcome screen whose code box also takes a personal code.
export function generateMetadata() {
  return appHomeMetadata("itineraries");
}

export default function AppHomeCodesVariantPage() {
  return <AppHomeView itineraries personalCodes />;
}
