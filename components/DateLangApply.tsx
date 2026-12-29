"use client";

import { useEffect } from "react";

function siteDateLang(): string {
  const asked = new URLSearchParams(window.location.search).get("lang");
  const lang = asked === "es" || asked === "he" || asked === "en" ? asked : (() => {
    try { return localStorage.getItem("wg-lang"); } catch { return null; }
  })();
  if (lang === "he") return "he";
  if (lang === "es") return "es";
  return "en-US";
}

/** Native date inputs follow the site language, not only the browser locale. */
export default function DateLangApply() {
  useEffect(() => {
    const apply = () => {
      const lang = siteDateLang();
      document.querySelectorAll<HTMLInputElement>('input[type="date"]').forEach((input) => {
        if (input.lang !== lang) input.lang = lang;
      });
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
