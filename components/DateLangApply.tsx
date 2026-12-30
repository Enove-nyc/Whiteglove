"use client";

import { useEffect } from "react";
import { formatSiteDate, siteDateLang } from "@/lib/site-dates";

function siteDateLangNow(): "en" | "es" | "he" {
  const asked = new URLSearchParams(window.location.search).get("lang");
  const lang = asked === "es" || asked === "he" || asked === "en" ? asked : (() => {
    try { return localStorage.getItem("wg-lang"); } catch { return null; }
  })();
  if (lang === "he") return "he";
  if (lang === "es") return "es";
  const html = document.documentElement.lang;
  return siteDateLang(html);
}

function paint(input: HTMLInputElement, lang: "en" | "es" | "he") {
  const tag = lang === "en" ? "en-US" : lang;
  if (input.lang !== tag) input.lang = tag;
  input.dir = lang === "he" ? "rtl" : "ltr";
  if (input.classList.contains("wg-date-native")) return;
  const shown = formatSiteDate(input.value, lang);
  let face = input.parentElement?.querySelector<HTMLElement>(":scope > .wg-date-localized");
  if (!face) {
    const wrap = input.parentElement;
    if (!wrap) return;
    if (getComputedStyle(wrap).position === "static") wrap.style.position = "relative";
    face = document.createElement("span");
    face.className = "wg-date-localized";
    face.setAttribute("aria-hidden", "true");
    wrap.appendChild(face);
  }
  face.textContent = shown;
  face.hidden = !shown;
  input.classList.toggle("wg-date-has-face", Boolean(shown));
}

/** Native date inputs follow the site language, not only the browser locale. */
export default function DateLangApply() {
  useEffect(() => {
    const apply = () => {
      const lang = siteDateLangNow();
      document.querySelectorAll<HTMLInputElement>('input[type="date"]').forEach((input) => paint(input, lang));
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["value"] });
    document.addEventListener("change", apply, true);
    document.addEventListener("input", apply, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("change", apply, true);
      document.removeEventListener("input", apply, true);
    };
  }, []);
  return null;
}
