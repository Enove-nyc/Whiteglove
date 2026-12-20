import LocalizedDeleteAccount from "@/components/page-views/LocalizedDeleteAccount";
import { pageMetadata } from "@/lib/seo";

// Prerendered Spanish and Hebrew copies of /delete-account for signed-out visitors
// (?lang=es or ?lang=he; lib/static-variants.ts). Hebrew is right to left.
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ lang: "es" }, { lang: "he" }];
}

export function generateMetadata() {
  return pageMetadata({
    brand: "itineraries",
    title: "Delete your account and data — White Glove Itineraries",
    description: "How to delete your White Glove Itineraries account, trip messages, photos, voice notes and notification settings.",
    path: "/delete-account",
  });
}

export default async function DeleteAccountLangVariantPage({ params }: { params: Promise<{ lang: string }> }) {
  const picked = (await params).lang === "he" ? "he" : "es";
  return <LocalizedDeleteAccount lang={picked} />;
}
