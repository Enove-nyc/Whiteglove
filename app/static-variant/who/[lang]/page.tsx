import WhoView, { whoMetadata } from "@/components/page-views/WhoView";
import { WHO_DOOR_PLACEHOLDER } from "@/lib/static-variants";
import { whoLang } from "@/lib/who-copy";

// Prerendered copies of the "Who are you?" page in English, Spanish and Hebrew,
// with a placeholder for the door that the Worker replaces per request
// (lib/static-variants.ts, whoTemplateFor; lib/prerendered-front.ts).
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ lang: "en" }, { lang: "es" }, { lang: "he" }];
}

export function generateMetadata() {
  return whoMetadata("itineraries");
}

export default async function WhoVariantPage({ params }: { params: Promise<{ lang: string }> }) {
  return <WhoView shareId={WHO_DOOR_PLACEHOLDER} lang={whoLang((await params).lang)} />;
}
