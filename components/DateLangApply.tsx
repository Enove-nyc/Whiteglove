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

/** Paint one date input. Returns true when the DOM actually changed. */
export function paintDateFace(input: HTMLInputElement, lang: "en" | "es" | "he"): boolean {
  const tag = lang === "en" ? "en-US" : lang;
  let changed = false;
  if (input.lang !== tag) {
    input.lang = tag;
    changed = true;
  }
  const dir = lang === "he" ? "rtl" : "ltr";
  if (input.dir !== dir) {
    input.dir = dir;
    changed = true;
  }
  if (input.classList.contains("wg-date-native")) return changed;
  const shown = formatSiteDate(input.value, lang);
  let face = input.parentElement?.querySelector<HTMLElement>(":scope > .wg-date-localized");
  if (!face) {
    const wrap = input.parentElement;
    if (!wrap) return changed;
    if (getComputedStyle(wrap).position === "static") wrap.style.position = "relative";
    face = document.createElement("span");
    face.className = "wg-date-localized";
    face.setAttribute("aria-hidden", "true");
    wrap.appendChild(face);
    changed = true;
  }
  if (face.textContent !== shown) {
    face.textContent = shown;
    changed = true;
  }
  const hide = !shown;
  if (face.hidden !== hide) {
    face.hidden = hide;
    changed = true;
  }
  const hasFace = Boolean(shown);
  if (input.classList.contains("wg-date-has-face") !== hasFace) {
    input.classList.toggle("wg-date-has-face", hasFace);
    changed = true;
  }
  return changed;
}

/** Native date inputs follow the site language, not only the browser locale. */
export default function DateLangApply() {
  useEffect(() => {
    let painting = false;
    const apply = () => {
      // Setting lang/dir or appending the localized face mutates the tree.
      // Without this guard, Spanish and Hebrew date typing re-enters apply
      // from the MutationObserver and the page hangs.
      if (painting) return;
      painting = true;
      try {
        const lang = siteDateLangNow();
        document.querySelectorAll<HTMLInputElement>('input[type="date"]').forEach((input) => paintDateFace(input, lang));
      } finally {
        painting = false;
      }
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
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
