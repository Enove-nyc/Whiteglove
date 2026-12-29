"use client";

import { useState, type ReactNode } from "react";
import CompanionApp from "@/components/companion/CompanionApp";
import PrintableItinerary from "@/components/PrintableItinerary";
import { buildDays, formatDateLong, type Itinerary } from "@/data/itinerary";
import { buildPrintTimeline } from "@/data/itinerary-print";
import type { CompanionTrip } from "@/data/companion-demo";
import type { SiteBrand } from "@/lib/site-brand-core";
import { localizeFlightLabel } from "@/lib/schedule-times";
import { PUBLIC_LANG_COPY } from "@/lib/public-lang-copy";
import { PRINT_EXTRA_COPY } from "@/lib/print-extra-copy";
import { localizeNote } from "@/lib/trip-wallet-copy";

/**
 * The same week, in the three places a trip actually lives.
 *
 * WHAT THIS PAGE USED TO BE. One printable document, and nothing else. That
 * document is a real deliverable and it stays — but it is the last of the
 * three things a trip is, and it was standing in for all of them. Somebody
 * deciding whether to plan a trip here was shown a PDF and asked to imagine
 * the planner and the phone.
 *
 * ONE TRIP BEHIND ALL THREE. Every view is built from the same
 * SAMPLE_ITINERARY: the days come from buildDays(), the same function that
 * lays out a customer's trip, and the app view is converted by
 * buildCompanionFromItinerary() — the same conversion a real client link goes
 * through. Nothing here is a mock-up of a screen. If the planner changes, this
 * page changes with it, which is the only way a sample stays true.
 *
 * THE SITE VIEW IS NOT THE PRINT VIEW SHRUNK. Paper wants a sheet per day and
 * a fixed measure; a page wants to be read down. Same entries, same order,
 * same computed times — laid out for a screen.
 */

type View = "site" | "app" | "print";

const TABS: ReadonlyArray<{ value: View; label: string; blurb: string }> = [
  { value: "site", label: "On the site", blurb: "Day-by-day itinerary." },
  { value: "app", label: "In the app", blurb: "Companion app." },
  { value: "print", label: "Printed", blurb: "Print layout." },
];

export default function SampleItineraryViews({
  itin,
  companion,
  siteBrand,
  action,
  lang = "en",
  dir,
}: {
  itin: Itinerary;
  /** Built on the server by the same conversion a real client link uses. Null when the trip has no dates. */
  companion: CompanionTrip | null;
  siteBrand: SiteBrand;
  action?: ReactNode;
  lang?: string;
  dir?: string;
}) {
  const [view, setView] = useState<View>("site");

  return (
    <>
      <div className="flex flex-wrap items-center gap-3" dir={dir}>
      <fieldset>
        <legend className="sr-only">{lang === "es" ? "¿Cómo quiere ver el ejemplo?" : lang === "he" ? <span lang="he" dir="rtl">איך תרצו לראות את הדוגמה?</span> : "How would you like to see the sample?"}</legend>
        <div className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const on = tab.value === view;
            // Not offered when the conversion produced nothing — a tab that
            // opens on an empty frame is worse than one that is not there.
            if (tab.value === "app" && !companion) return null;
            return (
              <label
                key={tab.value}
                className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-5 text-sm font-semibold transition ${
                  on
                    ? "border-[var(--navy)] bg-[var(--navy)] text-white"
                    : "border-[var(--gold-light)] bg-white text-[var(--navy)] hover:border-[var(--gold)]"
                }`}
              >
                <input
                  type="radio"
                  name="sample-view"
                  value={tab.value}
                  checked={on}
                  onChange={() => setView(tab.value)}
                  className="sr-only"
                />
                {lang === "es" ? ({ site: "En el sitio", app: "En la app", print: "Impreso" }[tab.value]) : lang === "he" ? <span lang="he" dir="rtl">{({ site: "באתר", app: "באפליקציה", print: "להדפסה" }[tab.value])}</span> : tab.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      {action}
      </div>

      <div className="mt-8">
        {view === "site" && <SiteView itin={itin} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />}
        {view === "app" && companion && (
          /* The client's side, and only that. advisorInbox is left off and the
             converted trip carries no `concierge` flag, so the advisor
             switches and the scripted demo tab do not exist here — what is
             drawn is what a traveler opens. */
          <div className="wg-sample-app overflow-hidden rounded-2xl border border-[var(--gold-light)]">
            <CompanionApp trip={companion} travelerPreview personalWalletKey="sample:rome" />
          </div>
        )}
        {view === "print" && <PrintableItinerary itin={itin} burials={{}} embedded siteBrand={siteBrand} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />}
      </div>
    </>
  );
}

/**
 * The trip as the site shows it: a day at a time, read down the page.
 *
 * Deliberately plain. It is not the planner's editing surface — there is
 * nothing here to edit and no account behind it — it is what the planner
 * produces, which is the thing somebody is deciding about.
 */

function sampleClock(text: string, lang: string) {
  if (lang !== "es" && lang !== "he") return text;
  return text.replace(/\b(\d{1,2}):(\d{2})\s*(AM|PM)\b/g, (_, h, m, ap) => {
    let n = Number(h);
    if (ap === "PM" && n !== 12) n += 12;
    if (ap === "AM" && n === 12) n = 0;
    return String(n).padStart(2, "0") + ":" + m;
  });
}

function sampleSiteText(text: string | undefined, lang: string) {
  if (!text) return "";
  if (lang !== "es" && lang !== "he") return text;
  const dict = PUBLIC_LANG_COPY[lang];
  const extra = PRINT_EXTRA_COPY[lang] ?? {};
  const one = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return value;
    if (dict[trimmed]) return dict[trimmed];
    if (lang === "es" && trimmed === "Ferry") return "Ferri";
    if (extra[trimmed]) return extra[trimmed];
    let out = localizeNote(localizeFlightLabel(trimmed, lang), lang);
    if (extra[out]) return extra[out];
    const minutes = /^(\d+)\s*min$/.exec(out);
    if (minutes) return minutes[1] + " " + (extra.min ?? "min");
    return out;
  };
  const parts = text.split(/(\s*(?:→|—)\s*)/);
  const joined = parts.length > 1
    ? parts.map((part) => (part.includes("→") || part.includes("—") ? part : one(part))).join("")
    : one(text);
  const clocked = sampleClock(joined, lang);
  return lang === "he" ? clocked.replaceAll("→", "←") : clocked;
}

function sampleFlightDetail(text: string, lang: string) {
  return sampleSiteText(text, lang);
}

function SiteView({ itin, lang = "en", dir }: { itin: Itinerary; lang?: string; dir?: string }) {
  const days = buildDays(itin);

  return (
    <div className="space-y-8" dir={dir}>
      {days.map((day) => {
        const entries = buildPrintTimeline(day);
        return (
          <section key={day.date} className="rounded-2xl border border-[var(--gold-light)] bg-[var(--surface)] p-5 sm:p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="font-[family-name:var(--font-display)] text-2xl leading-tight text-[var(--navy)]">
                {sampleSiteText(day.label || formatDateLong(day.date), lang)}
              </h3>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">
                {lang === "es" ? "Día" : lang === "he" ? <span lang="he" dir="rtl">יום</span> : "Day"} {day.index + 1}
              </p>
            </div>

            {day.lodging?.name && (
              <p className="mt-2 text-sm leading-6 text-stone-700">{lang === "es" ? "Alojamiento: " : lang === "he" ? <span lang="he" dir="rtl">לינה: </span> : "Sleeping: "}{sampleSiteText(day.lodging.name, lang)}</p>
            )}

            {entries.length === 0 ? (
              /* A day with nothing on it is a decision, not a gap — the
                 Shabbos in this week is deliberately empty. */
              <p className="mt-4 text-sm leading-6 text-stone-700">{lang === "es" ? "Nada programado." : lang === "he" ? <span lang="he" dir="rtl">אין תוכנית.</span> : "Nothing scheduled."}</p>
            ) : (
              <ol className="mt-5 space-y-4">
                {entries.map((entry, i) => (
                  <li key={`${sampleSiteText(entry.title, lang)}-${i}`} className="grid gap-x-4 gap-y-1 sm:grid-cols-[5.5rem_1fr]">
                    <p className="text-sm font-bold text-[var(--navy)]">{sampleClock(entry.time || "—", lang)}</p>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">
                        {sampleSiteText(entry.kind, lang)}
                      </p>
                      <p className="mt-0.5 font-semibold leading-6 text-[var(--navy)]">{sampleSiteText(entry.title, lang)}</p>
                      {entry.secondaryTitle && (
                        <p className="text-sm leading-6 text-stone-700">{sampleSiteText(entry.secondaryTitle, lang)}</p>
                      )}
                      {entry.detail && <p className="mt-0.5 whitespace-pre-line text-sm leading-6 text-stone-700">{sampleFlightDetail(entry.detail, lang)}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}

