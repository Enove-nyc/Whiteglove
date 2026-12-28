"use client";

import { useEffect, useState } from "react";

type Guest = { id: string; name: string; role: "view" | "edit"; hideWallet: boolean; accessRole?: string; invitation?: string; travelerId?: string | null };
type Trip = { id: string; name: string; shareId?: string };

/** Owner controls for each guest's view or edit access, and whether the wallet is hidden. */
export default function SharingPanel() {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [shareId, setShareId] = useState("");
  const [guests, setGuests] = useState<Guest[]>([]);
  const [note, setNote] = useState("");
  const [viewOnlyUrl, setViewOnlyUrl] = useState<string | null>(null);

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
      const body = await response.json() as { guests?: Guest[]; viewOnlyUrl?: string | null };
      setGuests(body.guests ?? []);
      setViewOnlyUrl(body.viewOnlyUrl ?? null);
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
            <p className="text-sm text-stone-600">{guest.accessRole ?? (guest.role === "edit" ? "co-organizer" : "traveler")} · {guest.invitation ?? "accepted"}</p>
            {guest.travelerId && shareId && <div className="mt-1 flex gap-3 text-sm"><button type="button" className="min-h-11 font-semibold underline" onClick={() => void fetch("/api/account/traveler-share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tripId: trips.find((trip) => trip.shareId === shareId)?.id, travelerId: guest.travelerId, action: "resend" }) }).then((r) => setNote(r.ok ? "Invitation sent." : "Could not resend."))}>Resend</button><button type="button" className="min-h-11 font-semibold underline" onClick={() => void fetch("/api/account/traveler-share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tripId: trips.find((trip) => trip.shareId === shareId)?.id, travelerId: guest.travelerId, action: "revoke" }) }).then((r) => setNote(r.ok ? "Access revoked." : "Could not revoke."))}>Revoke</button></div>}
            <div className="mt-2 flex flex-wrap gap-3 text-sm">
              <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name={guest.id} checked={guest.role === "view"} onChange={() => setGuests((rows) => rows.map((row) => row.id === guest.id ? { ...row, role: "view" } : row))} /> View</label>
              <label className="inline-flex min-h-11 items-center gap-2"><input type="radio" name={guest.id} checked={guest.role === "edit"} onChange={() => setGuests((rows) => rows.map((row) => row.id === guest.id ? { ...row, role: "edit" } : row))} /> Edit</label>
              <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={guest.hideWallet} onChange={(e) => setGuests((rows) => rows.map((row) => row.id === guest.id ? { ...row, hideWallet: e.target.checked } : row))} /> Hide wallet</label>
            </div>
          </li>
        ))}
      </ul>
      {guests.length > 0 && <button type="button" onClick={() => void save()} className="mt-4 min-h-11 rounded-xl bg-[#15204A] px-4 text-sm font-semibold text-white">Save</button>}
      {viewOnlyUrl && <p className="mt-3 text-sm"><a className="font-semibold underline" href={viewOnlyUrl}>View-only link</a></p>}
      {note && <p role="status" className="mt-3 text-sm text-stone-600">{note}</p>}
    </section>
  );
}
