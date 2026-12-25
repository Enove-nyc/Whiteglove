"use client";

import { useEffect } from "react";

const KEY = "wg-lang";

/**
 * Remembers the language chosen with ?lang=es or ?lang=he, and opens the share,
 * print and itinerary pages in that language when the address names none.
 * ?lang=en goes back to English and is remembered too.
 */
export default function RememberLang() {
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const asked = url.searchParams.get("lang");
      if (asked === "es" || asked === "he" || asked === "en") {
        localStorage.setItem(KEY, asked);
        document.cookie = `${KEY}=${asked}; path=/; max-age=31536000; samesite=lax`;
        return;
      }
      if (asked !== null) return;
      const saved = localStorage.getItem(KEY);
      if (saved === "es" || saved === "he") {
        url.searchParams.set("lang", saved);
        window.location.replace(url.toString());
      }
    } catch {
      /* storage blocked: the address decides */
    }
  }, []);
  return null;
}
