import PrivacyView, { privacyMetadata } from "@/components/page-views/PrivacyView";

// Prerendered Spanish and Hebrew in-app copies of /privacy?app=1 for signed-out
// visitors (?app=1&lang=es or ?app=1&lang=he; lib/static-variants.ts).
// The build sets <html lang> (and dir="rtl" for Hebrew) via scripts/prerendered-assets.ts.
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ lang: "es" }, { lang: "he" }];
}

export function generateMetadata() {
  return privacyMetadata("itineraries");
}

export default async function PrivacyAppLangVariantPage({ params }: { params: Promise<{ lang: string }> }) {
  const picked = (await params).lang === "he" ? "he" : "es";
  return <PrivacyView brand="itineraries" inApp pageLang={picked} />;
}
