"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { anchoredStyle, measureAnchor, useAnchorTracking, type AnchorBox } from "@/lib/anchored-panel";
import { leadingBlanks, pageWeekLang, rotateWeek, weekStartFor } from "@/lib/week-start";
import { localizeDateAriaLabel } from "@/lib/ui-i18n";
import { DATE_FIELD_COPY, chooseDateLabel, formatSiteDate, formatSiteMonthYear, siteDateLang, siteWeekdayInitials, todayLabel, type SiteDateLang } from "@/lib/site-dates";

// A date field that looks like the rest of the site.
//
// The browser's own date control cannot be styled. Every browser draws its own
// white box with bold black type and its own calendar popup, which is why the
// dates were the one part of the planner that looked like it came from
// somewhere else. Chrome will not let CSS near the calendar at all, so the only
// way to have the site's cream, navy and gold on a calendar is to draw one.
//
// This is that calendar. It keeps everything the native control gave us — a
// `min` that greys out impossible days, arrow keys, typing a date straight in,
// the same YYYY-MM-DD value going in and out — and adds nothing clever.
//
// Phones get this calendar too (owner, 22 November 2026: "our own calendar
// design ... our own colors"). The native input stays underneath, invisible,
// so a form still validates and submits the value.

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(iso: string) {
  const m = ISO.exec(iso ?? "");
  return m ? { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) } : null;
}

function isoOf(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function pageLang(): SiteDateLang {
  if (typeof document === "undefined") return "en";
  return siteDateLang(document.documentElement.lang);
}

/** How the date reads to a person, in the site language. */
export function readableDate(iso: string, lang: SiteDateLang = pageLang()): string {
  return formatSiteDate(iso, lang);
}

function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate();
}

function firstWeekday(y: number, m: number) {
  return new Date(Date.UTC(y, m, 1, 12)).getUTCDay();
}

function todayIso() {
  const now = new Date();
  return isoOf(now.getFullYear(), now.getMonth(), now.getDate());
}

export default function DateField({
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  className = "",
  ariaLabel,
  id,
  name,
}: {
  value: string;
  onChange: (value: string) => void;
  /**
   * For a form posted the ordinary way rather than read from React state —
   * the admin's server actions, which take a FormData. Without it those forms
   * had to use a bare `input type="date"`, which is exactly the control this
   * component exists to replace.
   */
  name?: string;
  /** Earliest allowed date, YYYY-MM-DD. Days before it cannot be chosen. */
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => parts(value) ?? parts(min ?? "") ?? parts(todayIso())!);
  const [lang, setLang] = useState<SiteDateLang>("en");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLang(pageLang());
  }, []);

  // Which month the calendar shows. Set when it opens rather than kept in step
  // with the value, because it only matters while it is open — and something
  // else may well have moved the value in the meantime (the end date being
  // carried along by the start, a flight lookup filling the form in).
  const openAt = () => setCursor(parts(value) ?? parts(min ?? "") ?? parts(todayIso())!);

  // Where the calendar goes. Measured against the viewport and drawn with
  // `position: fixed`, because the booking panel hides its overflow and used
  // to cut 181px off the bottom of the month. See lib/anchored-panel.ts.
  const [anchor, setAnchor] = useState<AnchorBox | null>(null);
  const remeasure = useCallback(() => setAnchor(measureAnchor(boxRef.current, 400)), []);
  useAnchorTracking(open, remeasure);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const weekStart = weekStartFor(pageWeekLang());
  const weekdays = rotateWeek(siteWeekdayInitials(lang), weekStart);
  const grid = useMemo(() => {
    const total = daysInMonth(cursor.y, cursor.m);
    const lead = leadingBlanks(firstWeekday(cursor.y, cursor.m), weekStart);
    const cells: Array<string | null> = Array(lead).fill(null);
    for (let d = 1; d <= total; d += 1) cells.push(isoOf(cursor.y, cursor.m, d));
    return cells;
  }, [cursor.y, cursor.m, weekStart]);

  const blocked = (iso: string) => Boolean((min && iso < min) || (max && iso > max));
  const step = (by: number) => {
    const m = cursor.m + by;
    setCursor({ ...cursor, y: cursor.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 });
  };

  const choose = (iso: string) => {
    if (blocked(iso)) return;
    onChange(iso);
    setOpen(false);
  };

  const shown = readableDate(value, lang);
  const localizedAria = localizeDateAriaLabel(ariaLabel, lang);
  const pick = chooseDateLabel(lang);
  const rtl = lang === "he";

  return (
    <div ref={boxRef} className="relative" dir={rtl ? "rtl" : undefined}>
      {/* The real value, so a form still validates and submits it. On a phone
          it sits invisible under the face below. */}
      <input
        id={id}
        name={name}
        type="date"
        value={value}
        min={min}
        max={max}
        required={required}
        disabled={disabled}
        aria-label={localizedAria}
        lang={lang === "en" ? "en-US" : lang} dir={rtl ? "rtl" : "ltr"}
        onChange={(e) => onChange(e.target.value)}
        className={`${className} wg-date-native`}
      />

      {/* The site's own calendar, over the top. */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!open) {
            setLang(pageLang());
            openAt();
            remeasure();
          }
          setOpen((v) => !v);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={localizedAria ? `${localizedAria}: ${shown || DATE_FIELD_COPY[lang].pick}` : `${pick}${shown ? `, ${shown}` : ""}`} lang={lang} dir={rtl ? "rtl" : "ltr"}
        className={`${className} wg-date-face absolute inset-0 flex min-h-11 items-center justify-between text-start disabled:opacity-60`}
      >
        <span className={value ? "text-[var(--navy)]" : "text-stone-700"}>{shown || pick}</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="ms-2 h-4 w-4 shrink-0 text-[var(--gold-ink)]">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M7 3v4M17 3v4M3 10h18" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={pick}
          lang={lang} dir={rtl ? "rtl" : "ltr"}
          style={anchoredStyle(anchor)}
          className="z-[var(--wg-z-popover)] w-[19rem] max-w-[92vw] border border-[var(--gold)] bg-[#FAF8F3] p-2 shadow-[0_16px_36px_rgba(23,45,82,.18)]"
        >
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => step(-1)} aria-label={DATE_FIELD_COPY[lang].prev} lang={lang} dir={rtl ? "rtl" : "ltr"} className="wg-cal-nav min-h-9 min-w-9 px-2 text-[var(--navy)] transition hover:text-[var(--gold-ink)]">
              <span className="inline-block rtl:-scale-x-100">‹</span>
            </button>
            <p className="font-[family-name:var(--font-display)] text-lg text-[var(--navy)]">
              {formatSiteMonthYear(cursor.y, cursor.m, lang)}
            </p>
            <button type="button" onClick={() => step(1)} aria-label={DATE_FIELD_COPY[lang].next} lang={lang} dir={rtl ? "rtl" : "ltr"} className="wg-cal-nav min-h-9 min-w-9 px-2 text-[var(--navy)] transition hover:text-[var(--gold-ink)]">
              <span className="inline-block rtl:-scale-x-100">›</span>
            </button>
          </div>

          <div className="mt-2 grid grid-cols-7 gap-0.5 text-center">
            {weekdays.map((d, i) => (
              <span key={i} className="py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-stone-700">
                {d}
              </span>
            ))}
            {grid.map((iso, i) =>
              iso === null ? (
                <span key={`pad-${i}`} />
              ) : (
                <button
                  key={iso}
                  type="button"
                  onClick={() => choose(iso)}
                  disabled={blocked(iso)}
                  aria-current={iso === value ? "date" : undefined}
                  className={`wg-cal-day h-7 text-sm transition sm:h-[34px] ${
                    iso === value
                      ? "bg-[var(--navy)] font-bold text-white"
                      : blocked(iso)
                        ? "text-stone-300"
                        : iso === todayIso()
                          ? "border border-[var(--gold)] text-[var(--navy)] hover:bg-[var(--cream-deep)]"
                          : "text-[var(--navy)] hover:bg-[var(--cream-deep)]"
                  }`}
                >
                  {Number(iso.slice(8))}
                </button>
              ),
            )}
          </div>

          <div className="mt-1 flex items-center justify-between border-t border-[var(--gold-light)] pt-1">
            <button
              type="button"
              onClick={() => choose(min && todayIso() < min ? min : todayIso())}
              className="wg-cal-nav text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4"
            >
              <span lang={lang} dir={rtl ? "rtl" : "ltr"}>{min && todayIso() < min ? DATE_FIELD_COPY[lang].earliest : todayLabel(lang)}</span>
            </button>
            {!required && value && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className="wg-cal-nav text-[11px] font-bold uppercase tracking-[0.1em] text-stone-700 underline decoration-stone-300 underline-offset-4"
              >
                <span lang={lang} dir={rtl ? "rtl" : "ltr"}>{DATE_FIELD_COPY[lang].clear}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
