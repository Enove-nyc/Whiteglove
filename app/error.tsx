"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ACTION_BUTTON_CLASS } from "@/lib/action-button";
import { ERROR_PAGE_COPY, type UiLang } from "@/lib/ui-i18n";

function detectLang(): UiLang {
  if (typeof window === "undefined") return "en";
  try {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (q === "es" || q === "he") return q;
    const htmlLang = (document.documentElement.lang || "").slice(0, 2);
    if (htmlLang === "es" || htmlLang === "he") return htmlLang;
    const saved = window.localStorage.getItem("wg-lang");
    if (saved === "es" || saved === "he") return saved;
  } catch { /* ignore */ }
  return "en";
}

export default function AppError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const [lang, setLang] = useState<UiLang>("en");
  useEffect(() => {
    setLang(detectLang());
    console.error("[app-error]", error);
  }, [error]);

  const c = ERROR_PAGE_COPY[lang];
  return (
    <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="flex min-h-screen items-center justify-center bg-[var(--cream)] px-5 py-20 text-[var(--ink)]">
      <div className="w-full max-w-xl rounded-2xl border border-[var(--gold-light)] bg-[var(--surface)] p-8 sm:p-10">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--gold-ink)]">{c.eyebrow}</p>
        <h1 className="mt-4 font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)] sm:text-4xl">
          {c.title}
        </h1>
        <p className="mt-4 leading-7 text-stone-600">{c.body}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => unstable_retry()}
            className={`inline-flex min-h-11 items-center ${ACTION_BUTTON_CLASS.primary}`}
          >
            {c.retry}
          </button>
          <Link
            href="/"
            className={`inline-flex min-h-11 items-center ${ACTION_BUTTON_CLASS.secondary}`}
          >
            {c.home}
          </Link>
        </div>
      </div>
    </main>
  );
}
