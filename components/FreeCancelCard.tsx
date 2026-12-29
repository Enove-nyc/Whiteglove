"use client";

import { useEffect, useState } from "react";
import { useSiteLang } from "@/components/GooglePlayBadge";
import { FREE_CANCEL_COPY, freeCancelSoonText } from "@/lib/public-lang-copy";

type Stay = { id: string; name: string; notes?: string; freeCancelUntil?: string; checkIn?: string };

function deadlineOf(stay: Stay): string {
  if (stay.freeCancelUntil && /^\d{4}-\d{2}-\d{2}$/.test(stay.freeCancelUntil)) return stay.freeCancelUntil;
  const note = stay.notes ?? "";
  const match = note.match(/free cancellation(?: until| by)?\s+(\d{4}-\d{2}-\d{2})/i);
  return match?.[1] ?? "";
}


function soon(until: string): string {
  const end = Date.parse(until + "T00:00:00Z");
  if (!Number.isFinite(end)) return "";
  const today = new Date().toISOString().slice(0, 10);
  const start = Date.parse(today + "T00:00:00Z");
  const days = Math.round((end - start) / 86_400_000);
  if (days < 0) return " · ended";
  if (days === 0) return " · ends today";
  if (days === 1) return " · ends tomorrow";
  if (days <= 3) return " · ends in " + days + " days";
  return "";
}

/** F-005: free-cancellation deadlines found on stays. */
function localizedUntil(iso: string, lang: "en" | "es" | "he"): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match || lang === "en") return iso;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  const locale = lang === "he" ? "he-IL" : "es-ES";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

export default function FreeCancelCard() {
  const [rows, setRows] = useState<{ id: string; name: string; until: string }[]>([]);
  useEffect(() => {
    void fetch("/api/account/itinerary", { cache: "no-store" }).then((res) => res.ok ? res.json() : null).then((data: { itinerary?: { lodging?: Stay[] } } | null) => {
      const lodging = data?.itinerary?.lodging ?? [];
      setRows(lodging.flatMap((stay) => {
        const until = deadlineOf(stay);
        return until ? [{ id: stay.id, name: stay.name, until }] : [];
      }));
    }).catch(() => undefined);
  }, []);
  const lang = useSiteLang();
  const title = FREE_CANCEL_COPY[lang].title;
  const untilWord = FREE_CANCEL_COPY[lang].until;
  if (!rows.length) return null;
  return (
    <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5" data-testid="free-cancel" dir={lang === "he" ? "rtl" : undefined}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.id}>
            <bdi>{row.name}</bdi>
            {" · "}
            {untilWord}{" "}
            <bdi dir={lang === "en" ? "ltr" : undefined} className="whitespace-nowrap">{localizedUntil(row.until, lang)}</bdi>
            {freeCancelSoonText(soon(row.until), lang)}
          </li>
        ))}
      </ul>
    </section>
  );
}
