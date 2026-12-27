"use client";

import { useEffect, useState } from "react";

type Suggestion = {
  id: string;
  title: string;
  dayDate?: string;
  time?: string;
  place?: string;
  note?: string;
  by?: string;
  status?: string;
  scope?: string;
};

/** Co-organizers and the owner review group suggestions. Travelers never see this list. */
export default function TripSuggestionReview({ shareId }: { shareId: string }) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const res = await fetch("/api/trip-group/suggestions?code=" + encodeURIComponent(shareId), { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : "Suggestions could not be loaded.");
      return;
    }
    const list = Array.isArray(data.suggestions) ? data.suggestions as Suggestion[] : [];
    setItems(list.filter((item) => (item.status ?? "pending") === "pending" && item.scope !== "only-me"));
    setError("");
  }

  useEffect(() => { void load(); }, [shareId]);

  async function decide(id: string, action: "approve" | "decline") {
    setBusy(id + action);
    const res = await fetch("/api/trip-group/suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: shareId, id, action }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : "That suggestion could not be updated.");
      return;
    }
    await load();
  }

  return (
    <section aria-labelledby="suggestion-review" className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 id="suggestion-review" className="text-lg font-bold">Suggestions to review</h2>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {items.length === 0 && !error && <p className="mt-2 text-sm text-slate-600">No suggestions are waiting for review.</p>}
      <ul className="mt-3 space-y-3">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border border-slate-200 p-3">
            <p className="font-semibold">{item.title}</p>
            <p className="mt-1 text-sm text-slate-600">{[item.dayDate, item.time, item.place, item.by ? "Suggested by " + item.by : ""].filter(Boolean).join(" · ")}</p>
            {item.note && <p className="mt-1 text-sm text-slate-600">{item.note}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={busy !== ""} onClick={() => void decide(item.id, "approve")} className="inline-flex min-h-11 items-center rounded-lg bg-[#15204A] px-4 text-sm font-semibold text-white disabled:opacity-50">Approve suggestion</button>
              <button type="button" disabled={busy !== ""} onClick={() => void decide(item.id, "decline")} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-semibold disabled:opacity-50">Decline suggestion</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
