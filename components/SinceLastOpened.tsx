"use client";

import { useEffect, useState } from "react";
import type { Itinerary } from "@/data/itinerary";

type Snap = {
  savedAt: string;
  draft: boolean;
  rows: Record<string, string>;
};

function rowsOf(itin: Itinerary): Record<string, string> {
  const rows: Record<string, string> = {};
  for (const a of itin.activities ?? []) {
    rows[`stop:${a.id}`] = [a.name, a.date ?? "", a.startTime ?? "", a.address ?? ""].join(" · ");
  }
  for (const f of itin.flights ?? []) {
    rows[`flight:${f.id}`] = [f.from, f.to, f.date ?? "", f.departTime ?? ""].filter(Boolean).join(" · ");
  }
  for (const l of itin.lodging ?? []) {
    rows[`stay:${l.id}`] = [l.name, l.checkIn ?? "", l.address ?? ""].join(" · ");
  }
  return rows;
}

function keyFor(itin: Itinerary, tripId: string | null) {
  return `wg-last-opened:${tripId || itin.title || "draft"}`;
}

/** Short list of what changed on this trip since this browser last opened it. */
export default function SinceLastOpened({ itin, tripId, guest }: { itin: Itinerary; tripId: string | null; guest: boolean }) {
  const [changes, setChanges] = useState<Array<{ id: string; before: string; after: string }>>([]);
  const [kind, setKind] = useState<"draft" | "published">("published");

  useEffect(() => {
    const key = keyFor(itin, tripId);
    const next = rowsOf(itin);
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const prev = JSON.parse(raw) as Snap;
        const ids = new Set([...Object.keys(prev.rows ?? {}), ...Object.keys(next)]);
        const diff: Array<{ id: string; before: string; after: string }> = [];
        for (const id of ids) {
          const before = prev.rows?.[id] ?? "";
          const after = next[id] ?? "";
          if (before !== after) diff.push({ id, before: before || "(not on the trip)", after: after || "(removed)" });
        }
        setChanges(diff.slice(0, 12));
        setKind(guest || prev.draft ? "draft" : "published");
      }
      window.localStorage.setItem(key, JSON.stringify({ savedAt: new Date().toISOString(), draft: guest, rows: next } satisfies Snap));
    } catch {
      /* storage unavailable */
    }
    // Snapshot once when this trip is opened, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

  if (!changes.length) return null;
  return (
    <section className="rounded-xl border border-[var(--gold-light)] bg-white p-4" data-testid="since-last-opened">
      <h2 className="text-base font-bold text-[var(--navy)]">What changed since you last opened this trip</h2>
      <p className="mt-1 text-xs text-stone-600">{kind === "draft" ? "Saved draft in this browser. These are not traveler-visible changes." : "Changes on the trip since your last visit."}</p>
      <ul className="mt-2 space-y-2 text-sm">
        {changes.map((change) => (
          <li key={change.id}>
            <button
              type="button"
              className="text-left underline decoration-[var(--gold)] underline-offset-2"
              onClick={() => {
                const id = change.id.split(":")[1];
                const el = document.getElementById(`trip-stop-${id}`) || document.getElementById(`trip-day-${id}`);
                el?.scrollIntoView({ block: "start", behavior: "smooth" });
              }}
            >
              {change.before} → {change.after}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
