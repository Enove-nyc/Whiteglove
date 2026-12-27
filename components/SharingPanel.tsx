"use client";

import { useEffect, useState } from "react";

type Guest = { id: string; name: string; role: "view" | "edit"; hideWallet: boolean };
type Trip = { id: string; name: string; shareId?: string };

/** Owner controls for each guest's view or edit access, and whether the wallet is hidden. */
export default function SharingPanel() {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [shareId, setShareId] = useState("");
  const [guests, setGuests] = useState<Guest[]>([]);
  const [note, setNote] = useState("");

  useEffect(() => {
    void fetch("/api/account/trips", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const body = await response.json() as { trips?: Trip[] };
      const shared = (body.trips ?? []).filter((trip) => trip.shareId);
      setTrips(shared);
      if (shared[0]?.shareId) setShareId(shared[0].shareId);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!shareId) return;
    void fetch("/api/trip-group/sharing?code=" + encodeURIComponent(shareId), { cache: "no-store" }).then(async (response) => {
      if (!response.ok) { setGuests([]); return; }
      const body = await response.json() as { guests?: Guest[] };
      setGuests(body.guests ?? []);
    }).catch(() => setGuests([]));
  }, [shareId]);

  async function save() {
    setNote("");
    const response = await fetch("/api/trip-group/sharing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: shareId, guests: guests.map((guest) => ({ id: guest.id, role: guest.role, hideWallet: guest.hideWallet })) }),
    });
    setNote(response.ok ? "Saved" : "Could not save sharing.");
  }

  if (!trips.length) return null;
  return (
    <section aria-labelledby="sharing-heading" className="mt-10">
      <h2 id="sharing-heading" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Sharing</h2>
      <label className="mt-4 block text-sm font-semibold text-[var(--navy)]">Trip
        <select value={shareId} onChange={(e) => setShareId(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3">
          {trips.map((trip) => <option key={trip.id} value={trip.shareId}>{trip.name}</option>)}
        </select>
      </label>
      <ul className="mt-4 space-y-3">
        {guests.map((guest) => (
          <li key={guest.id} className="rounded-xl border border-stone-200 bg-white p-3">
            <p className="font-semibold text-[var(--navy)]">{guest.name}</p>
            <div className="mt-2 flex flex-wrap gap-3 text-sm">
              <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name={guest.id} checked={guest.role === "view"} onChange={() => setGuests((rows) => rows.map((row) => row.id === guest.id ? { ...row, role: "view" } : row))} /> View</label>
              <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name={guest.id} checked={guest.role === "edit"} onChange={() => setGuests((rows) => rows.map((row) => row.id === guest.id ? { ...row, role: "edit" } : row))} /> Edit</label>
              <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={guest.hideWallet} onChange={(e) => setGuests((rows) => rows.map((row) => row.id === guest.id ? { ...row, hideWallet: e.target.checked } : row))} /> Hide wallet</label>
            </div>
          </li>
        ))}
      </ul>
      {guests.length > 0 && <button type="button" onClick={() => void save()} className="mt-4 min-h-11 rounded-xl bg-[#15204A] px-4 text-sm font-semibold text-white">Save</button>}
      {note && <p role="status" className="mt-3 text-sm text-stone-600">{note}</p>}
    </section>
  );
}
