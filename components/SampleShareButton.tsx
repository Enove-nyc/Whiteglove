"use client";

import { useState } from "react";

/** A public template link, never the visitor's private itinerary. */
export default function SampleShareButton({ path, title }: { path: string; title: string }) {
  const [status, setStatus] = useState("");
  const [link, setLink] = useState("");
  async function share() {
    const url = new URL(path, window.location.origin);
    url.searchParams.set("ref", "share");
    setStatus("");
    try {
      if (navigator.share) await navigator.share({ title, url: url.href });
      else { await navigator.clipboard.writeText(url.href); setStatus("Public template link copied."); }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setLink(url.href); setStatus("Copy the public template link below.");
    }
  }
  return <div className="mt-3"><button type="button" onClick={() => void share()} className="min-h-11 rounded-lg border border-[var(--gold-light)] px-4 text-sm font-semibold text-[var(--navy)]">Share this template</button>{status && <p role="status" className="mt-2 text-sm text-stone-600">{status}</p>}{link && <input aria-label="Public template link" readOnly value={link} onFocus={event => event.target.select()} className="mt-2 w-full rounded border px-2 py-2 text-sm" />}</div>;
}
