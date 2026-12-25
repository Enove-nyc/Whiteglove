"use client";

import { useState } from "react";

export default function AirportStatusCard() {
  const [airport, setAirport] = useState("JFK");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    setResult("");
    try {
      const response = await fetch("/api/airport-status?airport=" + encodeURIComponent(airport), { cache: "no-store" });
      const data = await response.json().catch(() => null) as { status?: string; reasons?: string[]; error?: string } | null;
      if (!response.ok || !data?.status) {
        setResult(data?.error || "Airport status is not available right now.");
        return;
      }
      setResult([data.status, ...(data.reasons ?? [])].join(" · "));
    } catch {
      setResult("Airport status is not available right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="text-lg font-semibold">US airport status</h2>
      <p className="mt-1 text-sm text-stone-600">Delays and ground stops from the FAA, for a three-letter US airport code.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm">Airport<input value={airport} onChange={(event) => setAirport(event.target.value)} maxLength={3} className="mt-1 block min-h-11 w-24 rounded-lg border border-stone-300 px-2 uppercase" /></label>
        <button type="button" onClick={check} disabled={busy} className="min-h-11 rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white">{busy ? "Checking…" : "Check status"}</button>
      </div>
      {result && <p className="mt-3 text-sm font-semibold" aria-live="polite">{result}</p>}
    </section>
  );
}
