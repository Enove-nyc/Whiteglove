"use client";

import { useEffect, useState } from "react";

type Trip = { days?: number; stops?: number; name?: string };

/** N-02: counts of the signed-in account's trips, days and stops. */
export default function TravelStatsCard() {
  const [stats, setStats] = useState<{ trips: number; days: number; stops: number } | null>(null);
  useEffect(() => {
    void fetch("/api/account/trips", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const body = await response.json() as { trips?: Trip[] };
      const trips = body.trips ?? [];
      setStats({
        trips: trips.length,
        days: trips.reduce((sum, trip) => sum + (trip.days ?? 0), 0),
        stops: trips.reduce((sum, trip) => sum + (trip.stops ?? 0), 0),
      });
    }).catch(() => {});
  }, []);
  if (!stats) return null;
  return (
    <section aria-labelledby="travel-stats-heading" className="mt-10">
      <h2 id="travel-stats-heading" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Travel stats</h2>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl border border-stone-200 bg-white p-3"><dt className="text-xs text-stone-600">Trips</dt><dd className="text-2xl font-semibold text-[var(--navy)]">{stats.trips}</dd></div>
        <div className="rounded-xl border border-stone-200 bg-white p-3"><dt className="text-xs text-stone-600">Days</dt><dd className="text-2xl font-semibold text-[var(--navy)]">{stats.days}</dd></div>
        <div className="rounded-xl border border-stone-200 bg-white p-3"><dt className="text-xs text-stone-600">Stops</dt><dd className="text-2xl font-semibold text-[var(--navy)]">{stats.stops}</dd></div>
      </dl>
    </section>
  );
}
