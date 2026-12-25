"use client";

import { useState } from "react";

/** Create or revoke a read-only link an AI assistant can read. */
export default function AiLinkPanel() {
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [note, setNote] = useState("");
  async function create() {
    setNote("");
    const res = await fetch("/api/account/ai-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.url) { setNote(data?.error || "Please log in first."); return; }
    setToken(data.token);
    setUrl(window.location.origin + data.url);
  }
  async function revoke() {
    if (!token) return;
    const res = await fetch("/api/account/ai-link", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    if (!res.ok) { setNote("That link is not active."); return; }
    setToken("");
    setUrl("");
    setNote("Link turned off.");
  }
  return (
    <section aria-labelledby="ai-link-heading" className="mt-8">
      <h2 id="ai-link-heading" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">AI assistant link</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" onClick={() => void create()} className="min-h-11 rounded-lg bg-[var(--navy)] px-4 text-sm font-semibold text-white">Create link</button>
        {token && <button type="button" onClick={() => void revoke()} className="min-h-11 rounded-lg border border-[var(--gold)] px-4 text-sm font-semibold text-[var(--navy)]">Turn off</button>}
      </div>
      {url && <p className="mt-3 break-all text-sm"><a className="underline" href={url}>{url}</a></p>}
      {note && <p role="status" className="mt-2 text-sm">{note}</p>}
    </section>
  );
}
