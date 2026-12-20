import { readFileSync } from "node:fs";

/**
 * The source of a public page. Some public pages keep their markup in a view under
 * components/page-views/ so that the page and its prerendered twin
 * (lib/static-variants.ts) draw the same thing; a test that reads the page for what it
 * says should read the view too.
 */
const VIEWS: Record<string, string> = {
  "app/page.tsx": "components/page-views/ItinerariesHomeView.tsx",
  "app/app/page.tsx": "components/page-views/AppHomeView.tsx",
  "app/about/page.tsx": "components/page-views/AboutView.tsx",
  "app/contact/page.tsx": "components/page-views/ContactView.tsx",
  "app/privacy/page.tsx": "components/page-views/PrivacyView.tsx",
  "app/terms/page.tsx": "components/page-views/TermsView.tsx",
  "app/assistant/page.tsx": "components/page-views/AssistantView.tsx",
  "app/find/[slug]/page.tsx": "components/page-views/FindView.tsx",
  "app/offline/page.tsx": "components/page-views/OfflineView.tsx",
  "app/sample-itineraries/page.tsx": "components/page-views/SampleItinerariesView.tsx",
  "app/sample-itinerary/page.tsx": "components/page-views/SampleItineraryView.tsx",
  "app/sample-itineraries/[slug]/page.tsx": "components/page-views/SampleItineraryDetailView.tsx",
  "app/join/page.tsx": "components/page-views/JoinView.tsx",
  "app/t/[shareId]/who/page.tsx": "components/page-views/WhoView.tsx",
  "app/i/[shareId]/who/page.tsx": "components/page-views/WhoView.tsx",
};

export function pageSource(path: string): string {
  const view = VIEWS[path];
  return readFileSync(path, "utf8") + (view ? "\n" + readFileSync(view, "utf8") : "");
}
