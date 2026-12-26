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
      <ul className="mt-2 space-y-2 text-sm">
        {oldTrips.map((trip) => (
          <li key={trip.id} className="flex items-center justify-between gap-3">
            <span>{trip.name}{trip.endDate ? " · ended " + trip.endDate : ""}</span>
            <button type="button" aria-label={"Delete " + trip.name} title="Delete" className="grid size-11 place-items-center rounded-full border border-stone-300" onClick={() => {
              if (!window.confirm("Delete this trip?")) return;
              void fetch("/api/account/trips", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "delete", id: trip.id }) }).then((res) => {
                if (res.ok) setOldTrips((rows) => rows.filter((row) => row.id !== trip.id));
              });
            }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
