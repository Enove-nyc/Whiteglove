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

function showWhen(value: string) {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return value;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(date);
  if (!m[4]) return day;
  const hour = Number(m[4]);
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 || 12;
  return day + ", " + h12 + ":" + m[5] + " " + suffix;
}

function clean(value: string | string[] | undefined, max = 80) {
  const text = Array.isArray(value) ? value[0] ?? "" : value ?? "";
  return text.replace(/[<>]/g, "").trim().slice(0, max);
}

const COPY = {
  en: { eyebrow: "Scheduled flight details", flight: "Flight", friend: "Follow a friend's flight", note: "This page shows the scheduled times that were shared. It is not live tracking and does not use a live flight-status service.", from: "From", to: "To", depart: "Scheduled departure", arrive: "Scheduled arrival", empty: "No flight schedule was included in this link." },
  es: { eyebrow: "Detalles del vuelo programado", flight: "Vuelo", friend: "Seguir el vuelo de un amigo", note: "Esta página muestra los horarios programados que se compartieron. No es seguimiento en vivo y no usa un servicio de estado de vuelos en vivo.", from: "Desde", to: "Hasta", depart: "Salida programada", arrive: "Llegada programada", empty: "Este enlace no incluye un horario de vuelo." },
  he: { eyebrow: "\u05de\u05e2\u05e7\u05d1 \u05d0\u05d7\u05e8 \u05d8\u05d9\u05e1\u05d4", flight: "\u05d8\u05d9\u05e1\u05d4", friend: "מעקב אחרי טיסה של חבר", note: "זה לא מעקב חי. \u05d4\u05d3\u05e3 \u05d4\u05d6\u05d4 \u05de\u05e6\u05d9\u05d2 \u05d0\u05ea \u05d6\u05de\u05e0\u05d9 \u05d4\u05d8\u05d9\u05e1\u05d4 \u05d4\u05de\u05ea\u05d5\u05db\u05e0\u05e0\u05d9\u05dd \u05e9\u05e9\u05d5\u05ea\u05e4\u05d5. \u05d4\u05d5\u05d0 \u05dc\u05d0 \u05de\u05e9\u05ea\u05de\u05e9 \u05d1\u05e9\u05d9\u05e8\u05d5\u05ea \u05e1\u05d8\u05d8\u05d5\u05e1 \u05d8\u05d9\u05e1\u05d5\u05ea \u05d7\u05d9.", from: "\u05de", to: "\u05d0\u05dc", depart: "\u05d4\u05de\u05e8\u05d0\u05d4 \u05de\u05ea\u05d5\u05db\u05e0\u05e0\u05ea", arrive: "\u05e0\u05d7\u05d9\u05ea\u05d4 \u05de\u05ea\u05d5\u05db\u05e0\u05e0\u05ea", empty: "\u05dc\u05d0 \u05e0\u05db\u05dc\u05dc \u05dc\u05d5\u05d7 \u05d6\u05de\u05e0\u05d9\u05dd \u05e9\u05dc \u05d8\u05d9\u05e1\u05d4 \u05d1\u05e7\u05d9\u05e9\u05d5\u05e8 \u05d4\u05d6\u05d4." },
} as const;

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
      <h1 className="mt-2 text-2xl font-bold">{clean(params.friend, 8) === "1" ? copy.friend : (flight || copy.flight)}</h1>
      <p className="mt-3 text-sm leading-6 text-stone-600">{copy.note}</p>
      <FollowFriendFlight lang={lang} />
      <dl className="mt-5 space-y-3 rounded-xl border border-[var(--gold-light)] bg-white p-4 text-sm">
        {from && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.from}</dt><dd className="font-semibold">{from}</dd></div>}
        {to && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.to}</dt><dd className="font-semibold">{to}</dd></div>}
        {depart && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.depart}</dt><dd className="font-semibold">{showWhen(depart)}</dd></div>}
        {arrive && <div><dt className="text-xs uppercase tracking-wide text-stone-500">{copy.arrive}</dt><dd className="font-semibold">{showWhen(arrive)}</dd></div>}
        {!flight && !depart && <p>{copy.empty}</p>}
      </dl>
      <p className="mt-6 text-sm"><Link href="/sample-itinerary" className="font-semibold underline">Back to the trip</Link></p>
    </main>
  );
}
