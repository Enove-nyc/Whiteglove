"use client";

import { useSiteLang, type SiteLang } from "@/components/GooglePlayBadge";

const LABEL: Record<SiteLang, string> = { en: "EN", es: "ES", he: "\u05e2\u05d1" };
const NAME: Record<SiteLang, string> = { en: "English", es: "Espa\u00f1ol", he: "\u05e2\u05d1\u05e8\u05d9\u05ea" };
const GROUP: Record<SiteLang, string> = { en: "Language", es: "Idioma", he: "\u05e9\u05e4\u05d4" };

function choose(next: SiteLang) {
  try {
    localStorage.setItem("wg-lang", next);
    document.cookie = `wg-lang=${next}; path=/; max-age=31536000; samesite=lax`;
  } catch { /* storage blocked: the address still carries the choice */ }
  const url = new URL(window.location.href);
  if (next === "en") url.searchParams.delete("lang");
  else url.searchParams.set("lang", next);
  window.location.assign(url.pathname + url.search + url.hash);
}

/** Visible language switch. Same three choices as the companion app: EN, ES, עב. */
export default function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const lang = useSiteLang();
  return (
    <div role="group" aria-label={GROUP[lang]} lang={lang} dir={lang === "he" ? "rtl" : "ltr"} data-testid="language-switch" className="inline-flex items-center rounded-full border border-[var(--gold-light)] bg-[#FFFDFC] p-0.5">
      {(["en", "es", "he"] as const).map((code) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={lang === code}
          aria-label={NAME[code]}
          title={NAME[code]}
          onClick={() => { if (code !== lang) choose(code); }}
          className={"min-h-9 min-w-9 rounded-full px-2 text-xs font-bold " + (lang === code ? "bg-[var(--navy)] text-white" : "text-[var(--navy)] hover:bg-[var(--cream-deep)]") + (compact ? " min-h-8 min-w-8" : "")}
        >
          {LABEL[code]}
        </button>
      ))}
    </div>
  );
}
