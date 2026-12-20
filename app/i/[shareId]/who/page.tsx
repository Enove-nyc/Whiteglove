import { notFound } from "next/navigation";
import AppUtilityHeader from "@/components/companion/AppUtilityHeader";
import WhoAreYou from "@/components/identity/WhoAreYou";
import { travelerCodesEnabled } from "@/lib/traveler-identity";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";
import { WHO_COPY, whoLang } from "@/lib/who-copy";

export async function generateMetadata() {
  const brand = await currentBrand();
  return { ...pageMetadata({ title: brand === "itineraries" ? "Who are you? — White Glove Itineraries" : "Who are you?", description: "Open your trip with your personal code.", path: "/who", noIndex: true }), referrer: "no-referrer" as const };
}
export const dynamic = "force-dynamic";

export default async function WhoPage({ params, searchParams }: { params: Promise<{ shareId: string }>; searchParams: Promise<{ lang?: string }> }) {
  if (!travelerCodesEnabled()) notFound();
  const { shareId } = await params;
  // ?lang=es or ?lang=he from the trip link; English otherwise.
  const lang = whoLang((await searchParams).lang);
  const t = WHO_COPY[lang];
  return <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="min-h-dvh bg-[#f5f6f9]">
    <AppUtilityHeader title={t.yourTrip} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} back={t.back} />
    <div className="mx-auto max-w-lg px-5 py-6"><WhoAreYou shareId={shareId} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} /></div>
  </main>;
}
