"use client";

import { useEffect, useState } from "react";

type Trip = { id: string; name: string; endDate?: string };

export default function OldTripsCard() {
  const [oldTrips, setOldTrips] = useState<Trip[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/api/account/trips", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { trips?: Trip[] } | null) => {
        if (!active || !data?.trips) return;
        const cutoff = new Date();
        cutoff.setMonth(cutoff.getMonth() - 12);
        setOldTrips(data.trips.filter((trip) => {
          if (!trip.endDate) return false;
          const end = Date.parse(trip.endDate + "T00:00:00Z");
          return Number.isFinite(end) && end < cutoff.getTime();
        }));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  if (!oldTrips.length) return null;
  return (
    <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="text-lg font-semibold">Trips older than 12 months</h2>
      <p className="mt-1 text-sm text-stone-600">These trips ended more than a year ago. They stay until you delete them yourself.</p>
      <ul className="mt-2 list-disc pl-5 text-sm">
        {oldTrips.map((trip) => <li key={trip.id}>{trip.name}{trip.endDate ? " · ended " + trip.endDate : ""}</li>)}
      </ul>
    </section>
  );
}
