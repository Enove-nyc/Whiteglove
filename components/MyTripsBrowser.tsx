"use client";

import { useMemo, useState, type ReactNode } from "react";

export type MyTripRow = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  draft: boolean;
  destination?: string;
  sharedWithMe?: boolean;
  node: ReactNode;
};

const FILTERS = [
  ["all", "All"],
  ["upcoming", "Upcoming"],
  ["in_progress", "In progress"],
  ["past", "Past"],
  ["drafts", "Drafts"],
  ["shared", "Shared with me"],
] as const;

function statusOf(trip: MyTripRow, today: string) {
  if (!trip.startDate || !trip.endDate) return "undated";
  if (trip.endDate < today) return "past";
  if (trip.startDate > today) return "upcoming";
  return "in_progress";
}

/** Filters the trips already on the page. Search stays on this screen. */
export default function MyTripsBrowser({ trips }: { trips: MyTripRow[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [q, setQ] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return trips.filter((trip) => {
      if (filter === "drafts" && !trip.draft) return false;
      if (filter === "shared" && !trip.sharedWithMe) return false;
      if (filter !== "all" && filter !== "drafts" && statusOf(trip, today) !== filter) return false;
      if (!needle) return true;
      return [trip.name, trip.startDate, trip.endDate, trip.destination ?? ""].some((value) => value.toLowerCase().includes(needle));
    });
  }, [trips, filter, q, today]);
  return (
    <div>
      <label className="sr-only" htmlFor="my-trips-search">Search trips</label>
      <input id="my-trips-search" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search trips" className="mb-3 min-h-12 w-full rounded-xl border border-slate-300 px-3 text-base" />
      <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Trip filters">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={filter === id} onClick={() => setFilter(id)} className={`min-h-11 rounded-full px-3 text-sm font-semibold ${filter === id ? "bg-[#1F5C3C] text-white" : "border border-slate-300 bg-white"}`}>{label}</button>
        ))}
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-600">No trips match.</p> : <ul className="space-y-2">{shown.map((trip) => <li key={trip.id}>{trip.node}</li>)}</ul>}
    </div>
  );
}
