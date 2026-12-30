"use client";

import { useEffect, useState } from "react";

const LABELS = {
  en: { show: "Show password", hide: "Hide password" },
  es: { show: "Mostrar contraseña", hide: "Ocultar contraseña" },
  he: { show: "הצגת הסיסמה", hide: "הסתרת הסיסמה", "lang=": "he" },
} as const;

function pageLang(): keyof typeof LABELS {
  if (typeof document === "undefined") return "en";
  const lang = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();
  return lang === "es" || lang === "he" ? lang : "en";
}

export default function PasswordVisibilityButton({ visible, onToggle, controls }: { visible: boolean; onToggle: () => void; controls?: string }) {
  const [lang, setLang] = useState<keyof typeof LABELS>("en");
  useEffect(() => { setLang(pageLang()); }, []);
  const copy = LABELS[lang];
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={visible ? copy.hide : copy.show}
      aria-pressed={visible}
      aria-controls={controls}
      lang={lang} dir={lang === "he" ? "rtl" : "ltr"}
      className="absolute end-1 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center text-[var(--navy)] hover:text-[var(--gold-ink)]"
    >
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" />
        <circle cx="12" cy="12" r="2.5" />
        {visible && <path d="m4 4 16 16" />}
      </svg>
    </button>
  );
}
