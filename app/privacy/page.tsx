import PrivacyView, { privacyMetadata } from "@/components/page-views/PrivacyView";
import { currentBrand } from "@/lib/site-brand";
import { privacyLang } from "@/lib/privacy-lang";

// Rendered per request, because which brand this policy names depends on which
// domain a visitor is actually on (see components/page-views/PrivacyView.tsx).
// The itineraries domain's signed-out visitors with no query string get a
// prerendered twin instead (lib/static-variants.ts); this runs for everybody else.
export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return privacyMetadata(await currentBrand());
}

export default async function PrivacyPolicyPage({ searchParams }: { searchParams: Promise<{ app?: string; lang?: string }> }) {
  const [query, brand] = await Promise.all([searchParams, currentBrand()]);
  return <PrivacyView brand={brand} inApp={query.app === "1"} pageLang={privacyLang(query.lang)} />;
}
