"use client";

import { useEffect, useState } from "react";

function readIncoming(): string {
  const hash = window.location.hash.startsWith("#quickadd=") ? window.location.hash.slice("#quickadd=".length) : "";
  const query = new URLSearchParams(window.location.search).get("quickadd") || "";
  const raw = hash || query;
  try { return decodeURIComponent(raw).slice(0, 1500); } catch { return raw.slice(0, 1500); }
}

/** Sends a booking captured on another site into a trip's Quick add. */
export default function SaveBookingClient() {
  const [text, setText] = useState("");
  const [trip, setTrip] = useState("");
  useEffect(() => {
    setText(readIncoming());
    setTrip(localStorage.getItem("wg-save-booking-trip") || "");
  }, []);
  async function openTrip() {
    const target = trip.trim();
    if (!target || !text.trim()) return;
    localStorage.setItem("wg-save-booking-trip", target);
    const lines = text.trim().split(/\n+/);
    const title = (lines[0] || "Saved booking").slice(0, 160);
    const foundUrl = lines.find((line) => /^https?:\/\//i.test(line.trim()))?.trim();
    await fetch("/api/save-booking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: target, title, url: foundUrl, note: text.trim().slice(0, 500), source: "save-booking" }),
    }).catch(() => null);
    let path = target;
    try {
      const url = new URL(target, window.location.origin);
      path = url.pathname + url.search;
    } catch { /* keep typed path */ }
    if (!path.startsWith("/")) path = "/i/" + encodeURIComponent(path) + "/app";
    window.location.href = path.split("#")[0] + "#quickadd=" + encodeURIComponent(text.trim());
  }
  return (
    <main className="mx-auto max-w-xl px-5 py-12">
      <h1 className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Save a booking</h1>
      <label className="mt-6 block text-sm font-semibold" htmlFor="save-booking-text">Booking</label>
      <textarea id="save-booking-text" value={text} onChange={(e) => setText(e.target.value)} rows={6} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2" />
      <label className="mt-4 block text-sm font-semibold" htmlFor="save-booking-trip">Trip link</label>
      <input id="save-booking-trip" value={trip} onChange={(e) => setTrip(e.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 px-3" />
      <button type="button" onClick={openTrip} className="mt-4 min-h-11 rounded-lg bg-[var(--navy)] px-4 text-sm font-semibold text-white">Open Quick add</button>
      <p className="mt-6 text-sm"><a href="/save-booking/wgi-save-booking-mv3.zip" download className="font-semibold underline">Download the Save a booking extension</a></p>
    </main>
  );
}
