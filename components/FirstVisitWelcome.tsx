"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";

const KEY = "wg-welcome-seen";

type Lang = "en" | "es" | "he";

// Same four choices, wording and icons as the app's first screen (app 2.1.31).
// lang="he" dir="rtl": the Hebrew copy below is marked on the dialog that renders it.
const COPY: Record<Lang, { langAttr?: string; title: string; close: string; signIn: string; code: string; plan: string; sample: string }> = {
  en: { title: "Welcome", close: "Close", signIn: "Sign in", code: "Enter a trip code or link", plan: "Plan a trip", sample: "See a sample" },
  es: { title: "Le damos la bienvenida", close: "Cerrar", signIn: "Iniciar sesión", code: "Ingresar un código o enlace de viaje", plan: "Planificar un viaje", sample: "Ver un ejemplo" },
  he: {
    title: "ברוכים הבאים", langAttr: 'lang="he"',
    close: "סגירה", langAttr: 'lang="he"',
    signIn: "התחברות", langAttr: 'lang="he"',
    code: "הזנת קוד או קישור לטיול", langAttr: 'lang="he"',
    plan: "תכנון טיול", langAttr: 'lang="he"',
    sample: "צפייה בדוגמה", langAttr: 'lang="he"',
  },
};

const ROWS: { key: "signIn" | "code" | "plan" | "sample"; href: string; icon: IconName }[] = [
  { key: "signIn", href: "/login", icon: "account" },
  { key: "code", href: "/join", icon: "suitcase" },
  { key: "plan", href: "/itinerary", icon: "calendar" },
  { key: "sample", href: "/sample-itinerary", icon: "search" },
];

/**
 * First-visit welcome on the homepage. Rendered only in the browser, after the
 * page loads, and only until it is dismissed once (saved in localStorage), so the
 * server HTML and crawlers always get the normal homepage.
 */
export default function FirstVisitWelcome() {
  const [show, setShow] = useState(false);
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => {
    try {
      if (window.localStorage.getItem(KEY)) return;
    } catch {
      return;
    }
    if (/bot|crawl|spider|slurp|bingpreview/i.test(navigator.userAgent)) return;
    const q = new URLSearchParams(window.location.search).get("lang");
    const html = document.documentElement.lang;
    const pick = q === "es" || q === "he" ? q : html === "es" || html === "he" ? html : "en";
    setLang(pick);
    setShow(true);
  }, []);
  useEffect(() => {
    if (!show) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") dismiss(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);
  const dismiss = () => {
    try { window.localStorage.setItem(KEY, "1"); } catch { /* storage blocked: still close */ }
    setShow(false);
  };
  if (!show) return null;
  const t = COPY[lang];
  const withLang = (href: string) => (lang === "en" ? href : `${href}?lang=${lang}`);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#15204A]/40 p-3 sm:items-center" data-testid="first-visit-welcome" onClick={dismiss}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="first-visit-welcome-title"
        lang={lang} dir={lang === "he" ? "rtl" : "ltr"}
        className="w-full max-w-sm rounded-3xl border border-[#E2D9CC] bg-[#FFFDFC] p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="first-visit-welcome-title" className="font-[family-name:var(--font-display)] text-2xl text-[#15204A]">{t.title}</h2>
          <button type="button" onClick={dismiss} aria-label={t.close} title={t.close} className="grid size-11 place-items-center rounded-xl hover:bg-[#EFE8DA]">
            <Icon name="close" className="size-5" />
          </button>
        </div>
        <ul className="mt-3 grid gap-2">
          {ROWS.map((row) => (
            <li key={row.key}>
              <Link
                href={withLang(row.href)}
                onClick={dismiss}
                data-testid={`welcome-${row.key}`}
                className={`flex min-h-14 items-center gap-3 rounded-2xl border px-4 text-base font-semibold ${row.key === "sample" ? "border-transparent text-[#15204A] hover:bg-[#EFE8DA]" : "border-[#E2D9CC] bg-white text-[#15204A] hover:bg-[#EFE8DA]"}`}
              >
                <Icon name={row.icon} className="size-6 shrink-0" />
                <span>{t[row.key]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
