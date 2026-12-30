"use client";

import { useEffect, useState } from "react";
import { coordinatesToPoint } from "@/data/route-utils";
import { forecastLabel } from "@/lib/site-dates";
import { WEATHER_LABEL, weatherKind, type WeatherKind } from "@/lib/weather-symbol";

type Point = { time?: string; data?: { instant?: { details?: { air_temperature?: number } }; next_1_hours?: { summary?: { symbol_code?: string } } } };

function langNow(): "en" | "es" | "he" {
  const lang = typeof document !== "undefined" ? document.documentElement.lang : "en";
  return lang.startsWith("he") ? "he" : lang.startsWith("es") ? "es" : "en";
}

function WeatherIcon({ kind }: { kind: WeatherKind }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (kind === "sun") return <svg {...common}><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" /></svg>;
  if (kind === "partly") return <svg {...common}><circle cx="8" cy="9" r="3" /><path d="M8 3v1.5M3.5 9H5M4.8 5.3l1 1" /><path d="M8 18h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.4A3 3 0 0 0 8 18z" /></svg>;
  if (kind === "rain") return <svg {...common}><path d="M7 16h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.4A3 3 0 0 0 7 16z" /><path d="M9 19v2M13 19v2M17 19v2" /></svg>;
  if (kind === "snow") return <svg {...common}><path d="M7 15h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.4A3 3 0 0 0 7 15z" /><path d="M9 19h.01M12 20h.01M15 19h.01" /></svg>;
  if (kind === "fog") return <svg {...common}><path d="M4 10h16M6 14h12M5 18h14" /></svg>;
  if (kind === "thunder") return <svg {...common}><path d="M7 14h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.4A3 3 0 0 0 7 14z" /><path d="m12 14-2 4h3l-2 4" /></svg>;
  return <svg {...common}><path d="M7 17h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.4A3 3 0 0 0 7 17z" /></svg>;
}

export default function DayForecast({ coordinates, date }: { coordinates?: string; date?: string }) {
  const [temp, setTemp] = useState("");
  const [kind, setKind] = useState<WeatherKind | null>(null);
  useEffect(() => {
    const point = coordinatesToPoint(coordinates);
    if (!point || !date) {
      setTemp("");
      setKind(null);
      return;
    }
    let active = true;
    fetch("/api/weather?lat=" + point.lat + "&lon=" + point.lng, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { properties?: { timeseries?: Point[] } } | null) => {
        if (!active || !data?.properties?.timeseries) return;
        const hit = data.properties.timeseries.find((row) => (row.time || "").startsWith(date));
        const value = hit?.data?.instant?.details?.air_temperature;
        if (typeof value !== "number") return;
        let unit: "f" | "c" = "c";
        try {
          const pref = (JSON.parse(localStorage.getItem("wg-display-prefs") || "{}") as { temp?: string }).temp;
          if (pref === "f") unit = "f";
          else if (pref !== "c") unit = (document.documentElement.lang || "en").startsWith("en") ? "f" : "c";
        } catch { /* default Celsius from the forecast source */ }
        const shown = unit === "f" ? Math.round(value * 9 / 5 + 32) : Math.round(value);
        setTemp(forecastLabel(langNow()) + shown + (unit === "f" ? "°F" : "°C"));
        setKind(weatherKind(hit?.data?.next_1_hours?.summary?.symbol_code));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [coordinates, date]);
  if (!temp) return null;
  const lang = langNow();
  const label = kind ? WEATHER_LABEL[lang][kind] : "";
  const creditCopy = {
    hebrew: "מזג אוויר: MET Norway (CC BY 4.0)",
  };
  const credit = lang === "he" ? creditCopy.hebrew : lang === "es" ? "Clima: MET Norway (CC BY 4.0)" : "Weather: MET Norway (CC BY 4.0)";
  return (
    <span className="text-sm font-semibold" lang={lang} dir={lang === "he" ? "rtl" : "ltr"}>
      <span className="inline-flex items-center gap-1.5">
        {temp}
        {kind && <span title={label} aria-label={label} className="inline-flex text-[var(--navy)]"><WeatherIcon kind={kind} /></span>}
      </span>
      <span lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="mt-0.5 block text-xs font-normal text-stone-500">{credit}</span>
    </span>
  );
}
