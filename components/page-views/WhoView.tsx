import AppUtilityHeader from "@/components/companion/AppUtilityHeader";
import WhoAreYou from "@/components/identity/WhoAreYou";
import { pageMetadata } from "@/lib/seo";
import type { SiteBrand } from "@/lib/site-brand-core";
import { WHO_COPY, type WhoLang } from "@/lib/who-copy";

/**
 * The "Who are you?" trip door (/t/<door>/who and /i/<share>/who), shared by
 * the two pages and their prerendered copies (app/static-variant/who/[lang]).
 * The copies are built with WHO_DOOR_PLACEHOLDER as the door, and the Worker
 * puts the real door in (lib/prerendered-front.ts). Nothing here checks the
 * door: the traveler list and every code check are the APIs' work
 * (/api/trip-identity/who, /api/trip-identity/claim), on the server.
 */
export function whoMetadata(brand: SiteBrand) {
  return { ...pageMetadata({ title: brand === "itineraries" ? "Who are you? — White Glove Itineraries" : "Who are you?", description: "Open your trip with your personal code.", path: "/who", noIndex: true }), referrer: "no-referrer" as const };
}

export default function WhoView({ shareId, lang }: { shareId: string; lang: WhoLang }) {
  const t = WHO_COPY[lang];
  return <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="min-h-dvh bg-[#f5f6f9]">
    <AppUtilityHeader title={t.yourTrip} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} back={t.back} />
    <div className="mx-auto max-w-lg px-5 py-6"><WhoAreYou shareId={shareId} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} /></div>
  </main>;
}
