"use client";

import { useEffect, useState } from "react";
import type { ItinTraveler } from "@/data/itinerary";

type Row = { id: string; name: string; accessRole: string; invitation: string; travelerId: string | null };

/** One sharing panel: who has access, resend, revoke, and the view-only link. */
export default function TripSharingPanel({ tripId, travelers }: { tripId: string | null; travelers: ItinTraveler[] }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [viewOnlyUrl, setViewOnlyUrl] = useState<string | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!tripId) return;
    let stop = false;
    fetch("/api/account/trips", { cache: "no-store" }).then((res) => res.json()).then((body: { trips?: Array<{ id: string; shareId?: string }> }) => {
      const trip = body.trips?.find((item) => item.id === tripId);
      if (!stop && trip?.shareId) setViewOnlyUrl(`/i/${encodeURIComponent(trip.shareId)}`);
    }).catch(() => {});
    return () => { stop = true; };
  }, [tripId]);
  useEffect(() => {
    setRows(travelers.map((traveler) => ({
      id: traveler.id,
      travelerId: traveler.id,
      name: traveler.name || "Traveler",
      accessRole: traveler.participantRole === "co-organizer" ? "Co-organizer" : "Traveler",
      invitation: traveler.hasOwnAccess ? "Invited" : "Not invited",
    })));
  }, [travelers]);
  async function act(travelerId: string, action: "resend" | "revoke") {
    if (!tripId) return;
    setNote("");
    const res = await fetch("/api/account/traveler-share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tripId, travelerId, action }),
    }).catch(() => null);
    setNote(res?.ok ? (action === "resend" ? "Invitation sent." : "Access revoked.") : "Could not update access.");
  }
  return (
    <section aria-labelledby="sharing-panel" className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
      <h3 id="sharing-panel" className="text-base font-semibold text-[var(--navy)]">Sharing</h3>
      <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-slate-700">
        <li>Invite a traveler — trip access, chat and assigned documents.</li>
        <li>Invite a co-organizer — editing access.</li>
        <li>Invite to comment — comment-only access.</li>
        <li>Copy view-only link — the published itinerary without private tickets or chat.</li>
      </ul>
      <ul className="mt-2 space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">{row.name}</span>
            <span>{row.accessRole}</span>
            <span className="text-slate-600">{row.invitation}</span>
            {row.travelerId && <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => void act(row.travelerId!, "resend")}>Resend</button>}
            {row.travelerId && <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => void act(row.travelerId!, "revoke")}>Revoke</button>}
          </li>
        ))}
      </ul>
      {viewOnlyUrl && <p className="mt-3 text-sm"><a className="font-semibold underline" href={viewOnlyUrl}>Copy view-only link</a></p>}
      {note && <p role="status" className="mt-2 text-sm">{note}</p>}
    </section>
  );
}
