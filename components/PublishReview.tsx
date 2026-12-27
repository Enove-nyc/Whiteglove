"use client";

import { useState } from "react";

type Change = { itemId: string; label: string; field: string; before: string | null; after: string | null };

/** Review saved draft changes before publishing them to travelers. */
export default function PublishReview({ tripId, onPublish, disabled }: { tripId: string | null; onPublish: () => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [error, setError] = useState("");
  async function review() {
    setOpen(true);
    setError("");
    if (!tripId) { setChanges([]); return; }
    const response = await fetch(`/api/account/itinerary/publish-diff?tripId=${encodeURIComponent(tripId)}`, { cache: "no-store" }).catch(() => null);
    const body = response ? await response.json().catch(() => null) as { changes?: Change[]; error?: string } | null : null;
    if (!response?.ok) { setError(body?.error || "Could not load the changes."); setChanges([]); return; }
    setChanges(body?.changes ?? []);
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void review()} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold">Review & publish</button>
      {open && (
        <span role="region" aria-label="Review and publish" className="block w-full rounded-xl border border-slate-200 bg-white p-3 text-sm">
          {error && <span className="block text-red-800">{error}</span>}
          {changes && changes.length === 0 && !error && <span className="block">No unpublished changes.</span>}
          {changes && changes.length > 0 && (
            <ul className="space-y-1">
              {changes.map((change) => (
                <li key={`${change.itemId}-${change.field}`}>{change.label}: {change.before ?? "—"} → {change.after ?? "—"}</li>
              ))}
            </ul>
          )}
          <button type="button" disabled={disabled} onClick={onPublish} className="mt-2 min-h-11 rounded-lg bg-[#15204A] px-3 font-semibold text-white">Publish changes</button>
          <button type="button" onClick={() => setOpen(false)} className="mt-2 ml-2 min-h-11 px-3 font-semibold underline">Close</button>
        </span>
      )}
    </span>
  );
}
