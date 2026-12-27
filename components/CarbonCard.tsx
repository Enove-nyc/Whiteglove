"use client";

import { useEffect, useState } from "react";
import { AIRPORTS } from "@/data/airports";

type Flight = { id: string; from: string; to: string };

function codeOf(value: string): string {
  const match = value.toUpperCase().match(/\b[A-Z]{3}\b/);
  return match?.[0] ?? value.trim().toUpperCase();
}

function kmBetween(from: string, to: string): number | null {
  const a = AIRPORTS.find((airport) => airport.code === codeOf(from));
  const b = AIRPORTS.find((airport) => airport.code === codeOf(to));
  if (!a || !b) return null;
  const rad = (n: number) => n * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** N-04: estimated flight carbon from airport distance. */
export default function CarbonCard() {
  const [kg, setKg] = useState<number | null>(null);
  useEffect(() => {
    void fetch("/api/account/itinerary", { cache: "no-store" }).then((res) => res.ok ? res.json() : null).then((data: { itinerary?: { flights?: Flight[] } } | null) => {
      let total = 0;
      let any = false;
      for (const flight of data?.itinerary?.flights ?? []) {
        const km = kmBetween(flight.from, flight.to);
        if (km == null) continue;
        any = true;
        total += km * 0.115;
      }
      setKg(any ? Math.round(total) : null);
    }).catch(() => undefined);
  }, []);
  if (kg == null) return null;
  return (
    <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5" data-testid="carbon-card">
      <h2 className="text-lg font-semibold">Flight carbon</h2>
      <p className="mt-1 text-sm text-stone-600">About {kg} kg CO2, estimated from airport distance.</p>
    </section>
  );
}
