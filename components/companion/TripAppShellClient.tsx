"use client";

import { useEffect, useState } from "react";
import CompanionApp from "@/components/companion/CompanionApp";
import ClientCodeMemory from "@/components/companion/ClientCodeMemory";
import SampleTripExit from "@/components/companion/SampleTripExit";

type Boot = {
  redirect?: string;
  unavailable?: boolean;
  sample?: boolean;
  memoryPath?: string | null;
  props?: Record<string, unknown>;
};

function routeFromLocation(): { kind: "t" | "i"; share: string; lang: string; screen: string } | null {
  const match = /^\/(t|i)\/([^/]+)\/app\/?$/.exec(window.location.pathname);
  if (!match) return null;
  const params = new URLSearchParams(window.location.search);
  return { kind: match[1] as "t" | "i", share: decodeURIComponent(match[2]), lang: params.get("lang") || "en", screen: params.get("screen") || "" };
}

export default function TripAppShellClient({ lang }: { lang: "en" | "es" | "he" }) {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const route = routeFromLocation();
    if (!route) { setFailed(true); return; }
    const query = new URLSearchParams({ kind: route.kind, share: route.share, lang: route.lang || lang });
    if (route.screen) query.set("screen", route.screen);
    fetch("/api/trip-app/bootstrap?" + query.toString(), { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("bootstrap");
        return res.json() as Promise<Boot>;
      })
      .then((data) => {
        if (data.redirect) { window.location.replace(data.redirect); return; }
        setBoot(data);
      })
      .catch(() => setFailed(true));
  }, [lang]);

  if (failed) return <div className="wg-trip-app-shell p-6"><p>This trip could not be opened.</p></div>;
  if (!boot) return <div className="wg-trip-app-shell" aria-busy="true" />;
  if (boot.unavailable) {
    return <main className="mx-auto max-w-lg p-6"><ClientCodeMemory path={null} /><h1 className="text-xl font-semibold">Trip invite unavailable</h1><p className="mt-2">This invite may have been revoked or issued to a different account. Ask the person who invited you for access.</p><a href="/app?enter=1" className="mt-6 flex min-h-12 items-center justify-center rounded-xl bg-[#2E211A] font-semibold text-white">Return to trips</a></main>;
  }
  const props = boot.props ?? {};
  const sampleNotice = boot.sample ? (
    <div key="sample-notice" className="shrink-0 border-b border-[var(--gold)]/30 bg-[var(--cream)] px-5 py-2.5 sm:px-8">
      <p className="mx-auto max-w-5xl text-xs leading-5 text-stone-700">
        <span className="font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)]">Sample</span> — a made-up
        trip, for seeing how the app works. Nothing here is booked.
      </p>
    </div>
  ) : null;
  return (
    <div className="wg-trip-app-shell">
      {boot.sample ? <span lang={lang} dir={lang === "he" ? "rtl" : "ltr"}><SampleTripExit lang={lang} /></span> : boot.memoryPath !== undefined ? <ClientCodeMemory path={boot.memoryPath} /> : null}
      <CompanionApp {...(props as object)} topNotice={sampleNotice ?? undefined} />
    </div>
  );
}
