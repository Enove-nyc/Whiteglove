import Link from "next/link";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";
import { BRAND_NAME } from "@/lib/site-brand-core";
import { pageLang } from "@/lib/page-lang";
import DocumentLang from "@/components/DocumentLang";
import FollowFriendFlight from "@/components/FollowFriendFlight";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const name = BRAND_NAME[await currentBrand()];
  return pageMetadata({
    title: `Scheduled flight details | ${name}`,
    description: "A shared view of a flight's scheduled times.",
    path: "/follow-flight",
    noIndex: true,
  });
}

function showWhen(value: string, lang: string = "en") {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return value;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  const locale = lang === "he" ? "he-IL" : lang === "es" ? "es" : "en-US";
  const day = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }).format(date);
  if (!m[4]) return day;
  const hour = Number(m[4]);
  if (lang === "es" || lang === "he") return day + ", " + String(hour).padStart(2, "0") + ":" + m[5];
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 || 12;
  return day + ", " + h12 + ":" + m[5] + " " + suffix;
}

function clean(value: string | string[] | undefined, max = 80) {
  const text = Array.isArray(value) ? value[0] ?? "" : value ?? "";
  return text.replace(/[<>]/g, "").trim().slice(0, max);
}

import { FOLLOW_FLIGHT_COPY as COPY } from "@/lib/follow-flight-copy";
import { localizeFlightLabel } from "@/lib/schedule-times";


/** Share-link view of a flight. Uses the schedule times in the link. No live flight-status provider. */
export default async function FollowFlightPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const lang = pageLang(Array.isArray(params.lang) ? params.lang[0] : params.lang);
  const copy = COPY[lang];
  const flight = clean(params.flight, 40);
  const from = clean(params.from, 80);
  const to = clean(params.to, 80);
  const depart = clean(params.depart, 40);
  const arrive = clean(params.arrive, 40);
  return (
    <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="mx-auto min-h-dvh max-w-lg px-5 py-8 text-[var(--navy)]">
      <DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">{copy.eyebrow}</p>
      <h1 className="mt-2 text-2xl font-bold">{clean(params.friend, 8) === "1" ? copy.friend : (flight && flight !== "Flight" ? flight : copy.flight)}</h1>
      <p className="mt-3 text-sm leading-6 text-stone-600">{copy.note}</p>
      <FollowFriendFlight pageLang={lang} />
      <dl className="mt-5 space-y-3 rounded-xl border border-[var(--gold-light)] bg-white p-4 text-sm">
        {from && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.from}</dt><dd className="font-semibold">{localizeFlightLabel(from, lang)}</dd></div>}
        {to && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.to}</dt><dd className="font-semibold">{localizeFlightLabel(to, lang)}</dd></div>}
        {depart && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.depart}</dt><dd className="font-semibold">{showWhen(depart, lang)}</dd></div>}
        {arrive && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.arrive}</dt><dd className="font-semibold">{showWhen(arrive, lang)}</dd></div>}
        {!flight && !depart && <p>{copy.empty}</p>}
      </dl>
      <p className="mt-6 text-sm"><Link href="/sample-itinerary" className="font-semibold underline">{copy.back}</Link></p>
    </main>
  );
}
