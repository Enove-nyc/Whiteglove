"use client";

import { useState } from "react";

/** Pin a hotel entrance, pickup, or message to one day, with directions. */
export default function DayMeetingPoint({ value, onSave }: { value: string; onSave: (next: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(!value);
  const maps = value ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(value)}` : "";
  return (
    <div className="mt-3 rounded-xl border border-[var(--gold-light)] bg-white px-3 py-2" data-testid="day-meeting-point">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)]">Meeting point</p>
      {value && !editing ? (
        <div className="mt-1 flex flex-wrap items-center gap-3 text-sm">
          <span>{value}</span>
          <a href={maps} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Directions</a>
          <button type="button" className="font-semibold underline" onClick={() => { setDraft(value); setEditing(true); }}>Change</button>
          <button type="button" className="font-semibold underline" onClick={() => { onSave(""); setDraft(""); setEditing(true); }}>Remove</button>
        </div>
      ) : (
        <form
          className="mt-1 flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const next = draft.trim();
            onSave(next);
            setEditing(!next);
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Hotel entrance, pickup, or a note"
            aria-label="Meeting point for this day"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-stone-300 px-3 text-sm"
          />
          <button type="submit" className="min-h-11 rounded-lg bg-[#2E211A] px-3 text-sm font-semibold text-white">Pin to this day</button>
        </form>
      )}
    </div>
  );
}
