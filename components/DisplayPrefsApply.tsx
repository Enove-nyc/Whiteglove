"use client";

import { useEffect } from "react";
import { applyDisplayPrefs } from "@/lib/display-prefs";

/** Applies saved display settings as soon as the page is interactive. */
export default function DisplayPrefsApply() {
  useEffect(() => {
    applyDisplayPrefs();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyDisplayPrefs();
    media.addEventListener("change", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      media.removeEventListener("change", onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);
  return null;
}
