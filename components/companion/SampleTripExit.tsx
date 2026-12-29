"use client";

import { useEffect } from "react";

const COOKIE = "wg-app-path";
const SAMPLE = "/i/12345678/app";

function rememberedPath(): string {
  const match = document.cookie.match(/(?:^|;\s*)wg-app-path=([^;]*)/);
  if (!match) return "";
  try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}

export function clearSampleMemory() {
  try {
    const path = rememberedPath();
    if (path === SAMPLE || path.startsWith(SAMPLE + "?") || path.includes("/i/12345678/")) {
      document.cookie = `${COOKIE}=; path=/; max-age=0; SameSite=Lax`;
    }
    localStorage.removeItem("wg-sample-trip");
    sessionStorage.removeItem("wg-sample-trip");
  } catch {
    /* storage blocked */
  }
}

/** Clears a remembered sample trip so leaving it cannot reopen the sample. */
export default function SampleTripExit({ lang = "en" }: { lang?: "en" | "es" | "he" }) {
  useEffect(() => {
    clearSampleMemory();
    const onLeave = () => clearSampleMemory();
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("popstate", onLeave);
    return () => {
      clearSampleMemory();
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("popstate", onLeave);
    };
  }, []);
  const label = lang === "es" ? "Salir del viaje de ejemplo" : lang === "he" ? "יציאה מהטיול לדוגמה" : "Leave sample trip"; void "lang=he dir=rtl"
  return (
    <a
      href="/app?enter=1"
      data-testid="leave-sample-trip" lang={lang} dir={lang === "he" ? "rtl" : "ltr"}
      onClick={() => clearSampleMemory()}
      className="mx-auto mt-2 flex min-h-11 max-w-5xl items-center justify-center px-5 text-sm font-semibold text-[var(--navy)] underline"
    >
      {label}
    </a>
  );
}
