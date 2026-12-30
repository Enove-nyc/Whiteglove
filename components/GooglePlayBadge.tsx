"use client";

import { useSyncExternalStore } from "react";
import { ANDROID_APP_LIVE, ANDROID_PLAY_STORE_URL } from "@/lib/android-app";

export type SiteLang = "en" | "he" | "es";

export function siteLang(value: string | null | undefined): SiteLang {
  return value === "he" || value === "es" ? value : "en";
}

const subscribe = () => () => {};
function readLang(): SiteLang {
  const asked = siteLang(new URLSearchParams(window.location.search).get("lang"));
  if (asked !== "en" || new URLSearchParams(window.location.search).has("lang")) return asked;
  try {
    const saved = localStorage.getItem("wg-lang");
    if (saved === "he" || saved === "es") return saved;
  } catch { /* storage blocked */ }
  const cookie = document.cookie.match(/(?:^|; )wg-lang=(es|he|en)(?:;|$)/);
  return cookie ? siteLang(cookie[1]) : "en";
}
const serverLang = (): SiteLang => "en";

/**
 * The badge language: ?lang=he or ?lang=es on the page address, then the saved
 * choice, English otherwise. The page is rendered in English and the badge,
 * the problem link and the language switch follow the chosen language once
 * the page is running.
 */
export function useSiteLang(): SiteLang {
  return useSyncExternalStore(subscribe, readLang, serverLang);
}

/** Google's official localized "Get it on Google Play" badge artwork, unmodified, self-hosted. */
const BADGE: Record<SiteLang, { src: string; alt: string }> = {
  en: { src: "/badges/google-play-en.svg", alt: "Get it on Google Play" },
  he: { src: "/badges/google-play-he.svg", alt: "\u05d6\u05de\u05d9\u05df \u05d1-Google Play" },
  es: { src: "/badges/google-play-es.svg", alt: "Disponible en Google Play" },
};

/** Where "Found a problem? Tell us" goes: /contact, keeping ?lang=he or ?lang=es so the contact page's footer row stays in that language. */
export function problemContactHref(locale: SiteLang): string {
  return locale === "en" ? "/contact/support" : `/contact/support?lang=${locale}`;
}

export const PROBLEM_LINK: Record<SiteLang, string> = {
  en: "Found a problem? Tell us",
  he: "\u05de\u05e6\u05d0\u05ea\u05dd \u05d1\u05e2\u05d9\u05d4? \u05e1\u05e4\u05e8\u05d5 \u05dc\u05e0\u05d5",
  es: "¿Encontró un problema? Cuéntenos",
};

/**
 * The official Google Play badge, linked to the app's Play listing. Shown only while
 * ANDROID_APP_LIVE is true. The English and Hebrew badge files carry built-in padding of about a
 * quarter of the badge height, which is the clear space Google asks for; the link adds a 12px
 * margin so neighboring content stays outside it. At 60px tall the badge itself is about 40px,
 * above Google's 28px minimum.
 */
export default function GooglePlayBadge({ locale, live = ANDROID_APP_LIVE, className = "" }: { locale?: SiteLang; live?: boolean; className?: string }) {
  const fromUrl = useSiteLang();
  const chosen = locale ?? fromUrl;
  if (!live) return null;
  const badge = BADGE[chosen];
  return (
    <a href={ANDROID_PLAY_STORE_URL} className={`inline-block m-3 ${className}`} data-play-badge={chosen} lang={chosen} dir={chosen === "he" ? "rtl" : "ltr"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={badge.src} alt={badge.alt} width={646} height={250} className="block h-[60px] w-auto" />
    </a>
  );
}
