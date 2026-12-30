"use client";

import { useEffect, useState } from "react";
import { coordinatesToPoint } from "@/data/route-utils";

type Point = { time?: string; data?: { instant?: { details?: { air_temperature?: number } }; next_1_hours?: { summary?: { symbol_code?: string } } } };

function langNow(): "en" | "es" | "he" {
  const lang = typeof document !== "undefined" ? document.documentElement.lang : "en";
  return lang.startsWith("he") ? "he" : lang.startsWith("es") ? "es" : "en";
}

export default function DayForecast({ coordinates, date }: { coordinates?: string; date?: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const point = coordinatesToPoint(coordinates);
    if (!point || !date) {
      setText("");
      return;
    }
    let active = true;
    fetch("/api/weather?lat=" + point.lat + "&lon=" + point.lng, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { properties?: { timeseries?: Point[] } } | null) => {
        if (!active || !data?.properties?.timeseries) return;
        const hit = data.properties.timeseries.find((row) => (row.time || "").startsWith(date));
        const temp = hit?.data?.instant?.details?.air_temperature;
        if (typeof temp !== "number") return;
        const symbol = hit?.data?.next_1_hours?.summary?.symbol_code?.replaceAll("_", " ");
        let unit: "f" | "c" = "c";
        try {
          const pref = (JSON.parse(localStorage.getItem("wg-display-prefs") || "{}") as { temp?: string }).temp;
          if (pref === "f") unit = "f";
          else if (pref !== "c") unit = (document.documentElement.lang || "en").startsWith("en") ? "f" : "c";
        } catch { /* default Celsius from the forecast source */ }
        const shown = unit === "f" ? Math.round(temp * 9 / 5 + 32) : Math.round(temp);
        const label = langNow() === "he" ? "תחזית " : langNow() === "es" ? "Pronóstico " : "Forecast ";
        setText(label + shown + (unit === "f" ? "°F" : "°C") + (symbol ? " · " + symbol : ""));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [coordinates, date]);
  if (!text) return null;
  const lang = typeof document !== "undefined" ? document.documentElement.lang : "en";
  const creditCopy = {
    hebrew: "מזג אוויר: MET Norway (CC BY 4.0)",
  };
  const credit = lang.startsWith("he") ? creditCopy.hebrew : lang.startsWith("es") ? "Clima: MET Norway (CC BY 4.0)" : "Weather: MET Norway (CC BY 4.0)";
  return <span className="text-sm font-semibold" lang={lang.startsWith("he") ? "he" : lang.startsWith("es") ? "es" : "en"} dir={lang.startsWith("he") ? "rtl" : "ltr"}>{text}<span className="mt-0.5 block text-xs font-normal text-stone-500">{credit}</span></span>;
}
