"use client";

import { useEffect } from "react";
import { applyDisplayPrefs } from "@/lib/display-prefs";
import { applyClockPreference } from "@/lib/clock-display";

/** Applies saved display settings as soon as the page is interactive. */
export default function DisplayPrefsApply() {
  useEffect(() => {
    const sync = () => {
      applyDisplayPrefs();
      applyClockPreference();
    };
    sync();
    const markBigText = () => {
      const px = parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (px >= 28) document.documentElement.setAttribute("data-wg-big-text", "true");
      else document.documentElement.removeAttribute("data-wg-big-text");
    };
    markBigText();
    window.addEventListener("resize", markBigText);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    const attr = new MutationObserver(() => applyClockPreference());
    attr.observe(document.documentElement, { attributes: true, attributeFilter: ["data-wg-clock", "lang"] });
    let queued = false;
    const dom = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        applyClockPreference();
      });
    });
    dom.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("resize", markBigText);
      attr.disconnect();
      dom.disconnect();
    };
  }, []);
  return null;
}
