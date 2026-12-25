"use client";

import { useState } from "react";

const HEBREW_LOCATION = {
  hebrew: { mine: "המיקום שלי", off: "המיקום כבוי" } };

/** G6: show where you are, only after you tap and only if the browser allows it. Nothing is sent to the server. */
export default function MyLocationButton({ lang, onLocated }: { lang: string; onLocated?: (point: { lat: number; lng: number }) => void }) {
  const [state, setState] = useState<{ lat: number; lng: number } | "denied" | "asking" | null>(null);
  const label = lang === "he" ? HEBREW_LOCATION.hebrew.mine : lang === "es" ? "Mi ubicación" : "My location";
  function ask() {
    if (!navigator.geolocation) { setState("denied"); return; }
    setState("asking");
    navigator.geolocation.getCurrentPosition(
      (pos) => { const point = { lat: pos.coords.latitude, lng: pos.coords.longitude }; setState(point); onLocated?.(point); },
      () => setState("denied"),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={ask} aria-label={label} title={label} data-testid="my-location" className="grid size-11 place-items-center rounded-xl border border-slate-200 bg-white text-[#15204A]">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="8" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2" /></svg>
      </button>
      {state && typeof state === "object" && (
        <a data-testid="my-location-link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${state.lat.toFixed(5)},${state.lng.toFixed(5)}`} className="text-sm font-semibold text-[#1F5C3C] underline">
          {label} · {state.lat.toFixed(4)}, {state.lng.toFixed(4)}
        </a>
      )}
      {state === "denied" && <span role="status" className="text-xs text-slate-600">{lang === "he" ? HEBREW_LOCATION.hebrew.off : lang === "es" ? "Ubicación desactivada" : "Location is off"}</span>}
    </div>
  );
}
