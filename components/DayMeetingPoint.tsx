"use client";

import { useEffect, useState } from "react";
import { detectClientLang, MEETING_POINT_COPY, type UiLang } from "@/lib/ui-i18n";

/** Pin a hotel entrance, pickup, or message to one day, with directions. */
export default function DayMeetingPoint({ value, onSave }: { value: string; onSave: (next: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(!value);
  const [lang, setLang] = useState<UiLang>("en");
  useEffect(() => {
    setLang(detectClientLang());
  }, []);
  const copy = MEETING_POINT_COPY[lang];
  const maps = value ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(value)}` : "";
  return (
    <div className="mt-3 rounded-xl border border-[var(--gold-light)] bg-white px-3 py-2" data-testid="day-meeting-point">
      <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)]">{copy.heading}</p>
      {value && !editing ? (
        <div className="mt-1 flex flex-wrap items-center gap-3 text-sm">
          <span>{value}</span>
          <a href={maps} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{copy.directions}</a>
          <button type="button" className="font-semibold underline" onClick={() => { setDraft(value); setEditing(true); }}>{copy.change}</button>
          <button type="button" className="font-semibold underline" onClick={() => { onSave(""); setDraft(""); setEditing(true); }}>{copy.remove}</button>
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
            placeholder={copy.placeholder}
            aria-label={copy.ariaLabel}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-stone-300 px-3 text-sm"
          />
          <button type="submit" className="min-h-11 rounded-lg bg-[#2E211A] px-3 text-sm font-semibold text-white">{copy.pin}</button>
        </form>
      )}
    </div>
  );
}
