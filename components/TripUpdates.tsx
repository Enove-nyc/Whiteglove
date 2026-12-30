import Link from "next/link";
import { tripUpdatesFor } from "@/lib/trip-updates-data";
import type { TripUpdate } from "@/lib/trip-updates";
import { changesOnPrefix, localizeTripUpdateText, yourTripFallback, type UiLang } from "@/lib/ui-i18n";

const TONES: Record<TripUpdate["tone"], string> = {
  ok: "border-emerald-600",
  caution: "border-amber-500",
  warn: "border-orange-600",
  danger: "border-red-600",
  unknown: "border-[var(--gold)]",
};

export default async function TripUpdates({ email, today, lang = "en" }: { email: string; today: string; lang?: UiLang }) {
  const { trip, updates } = await tripUpdatesFor(email, today);
  if (!trip || updates.length === 0) return null;

  return (
    <section aria-labelledby="trip-updates-heading" lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="mt-10">
      <h2 id="trip-updates-heading" className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">
        {changesOnPrefix(lang)}{trip.name || yourTripFallback(lang)}
      </h2>
      <ul className="mt-4 flex flex-col gap-3">
        {updates.map((update) => (
          <li key={update.id} className={`rounded-lg border-l-4 bg-[#fcfaf6] px-4 py-3 ${TONES[update.tone]}`}>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)]">{localizeTripUpdateText(update.label, lang)}</p>
            <p className="mt-1 font-semibold leading-6 text-[var(--navy)]">{localizeTripUpdateText(update.title, lang)}</p>
            {update.detail && <p className="mt-1 text-sm leading-6 text-stone-600">{localizeTripUpdateText(update.detail, lang)}</p>}
            {update.href && (
              <p className="mt-2">
                <Link href={update.href} className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)] underline">
                  {localizeTripUpdateText("View on trip", lang)}
                </Link>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
