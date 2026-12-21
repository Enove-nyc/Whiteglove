import PrivacyView, { privacyMetadata } from "@/components/page-views/PrivacyView";

// Prerendered Spanish and Hebrew copies of /privacy for signed-out visitors
// (?lang=es or ?lang=he; lib/static-variants.ts). The same PrivacyView as
// /privacy, so an edited published policy shows as it does on the page itself.
// Hebrew is right to left. The build sets <html lang> (and dir for Hebrew) on
// these copies (scripts/prerendered-assets.ts).
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ lang: "es" }, { lang: "he" }];
}

export function generateMetadata() {
  return privacyMetadata("itineraries");
}

export default async function PrivacyLangVariantPage({ params }: { params: Promise<{ lang: string }> }) {
  const picked = (await params).lang === "he" ? "he" : "es";
  return <PrivacyView brand="itineraries" pageLang={picked} />;
}
