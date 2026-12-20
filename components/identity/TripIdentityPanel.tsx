"use client";

import { useCallback, useEffect, useState } from "react";

type Row = { id: string; travelerId: string | null; name: string; role: string; status: string; code: string | null; link: string | null; codeIssuedAt: string | null; signIns: number };
type Candidate = { memberId: string; names: string[]; messages: number; first: string; last: string; source: string; onRoster: boolean; rosterName: string | null };
type Merge = { id: string; at: string; from: string[]; into: string; undoneAt?: string; retired: { id: string; name: string }[]; canUndo?: boolean };

const DAY = 24 * 3600 * 1000;

/**
 * The organizer's personal-code tools: each traveler's code (issue, rotate,
 * remove), renames, and merging duplicate chat identities with 30-day undo.
 * Renders nothing when personal codes are off (the routes answer 404).
 */
export default function TripIdentityPanel({ tripId }: { tripId: string | null }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dupes, setDupes] = useState<Candidate[] | null>(null);
  const [merges, setMerges] = useState<Merge[]>([]);
  const [into, setInto] = useState("");
  const [picked, setPicked] = useState<string[]>([]);

  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    if (!tripId) return;
    let active = true;
    fetch(`/api/trip-identity/members?trip=${encodeURIComponent(tripId)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as { members?: Row[]; message?: string; error?: string };
        if (!active) return;
        if (response.status === 404 && data.error === "disabled") { setOff(true); return; }
        if (!response.ok) { setError(data.message || "Personal codes could not be loaded."); return; }
        setRows(data.members ?? []);
      })
      .catch(() => { if (active) setError("Personal codes could not be loaded."); });
    return () => { active = false; };
  }, [tripId, version]);

  async function post(url: string, body: Record<string, unknown>) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tripId, ...body }) });
      const data = await response.json().catch(() => ({})) as Record<string, unknown> & { message?: string };
      if (!response.ok) throw new Error(data.message || "That did not work. Please try again.");
      return data;
    } catch (problem) { setError(problem instanceof Error ? problem.message : "That did not work."); return null; }
    finally { setBusy(false); }
  }
  async function findDupes() {
    setBusy(true); setError("");
    try {
      const [d, m] = await Promise.all([
        fetch(`/api/trip-identity/duplicates?trip=${encodeURIComponent(tripId!)}`, { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/trip-identity/merge?trip=${encodeURIComponent(tripId!)}`, { cache: "no-store" }).then((r) => r.json()),
      ]) as [{ candidates?: Candidate[] }, { merges?: Merge[] }];
      const now = Date.now();
      setDupes(d.candidates ?? []); setMerges((m.merges ?? []).map((x) => ({ ...x, canUndo: !x.undoneAt && now - Date.parse(x.at) < 30 * DAY })));
    } catch { setError("Chat identities could not be loaded."); } finally { setBusy(false); }
  }

  if (off || !tripId) return null;
  const active = (rows ?? []).filter((r) => r.status === "active");
  return <section aria-labelledby="trip-identity-heading" className="mt-6 rounded-xl border border-[var(--gold-light)] bg-white p-4 text-sm text-[var(--navy)]">
    <h3 id="trip-identity-heading" className="font-semibold">Personal codes</h3>
    <p className="mt-1 text-xs leading-5 text-slate-600">Give each traveler their own code. With it they open the trip, chat, pay and fill in their details on any device — as the same person every time. Changing a code signs out everyone who used the old one.</p>
    {rows === null && !error ? <p className="mt-2 text-xs">Loading…</p> : null}
    <ul className="mt-3 space-y-3">{active.filter((r) => r.travelerId).map((r) => <li key={r.id} className="rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{r.name}</span>
        {r.code ? <code className="rounded bg-slate-100 px-2 py-1 font-mono tracking-widest">{r.code}</code> : <span className="text-xs text-slate-500">No code yet</span>}
        <span className="text-xs text-slate-500">{r.signIns} sign-in{r.signIns === 1 ? "" : "s"}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={busy} className="min-h-11 px-2 font-semibold underline" onClick={async () => { if (r.code && !window.confirm(`Change ${r.name}'s code? Every device using the old code is signed out.`)) return; const d = await post("/api/trip-identity/members", { action: "issue", travelerId: r.travelerId }); if (d) { setNotice(`New code for ${r.name}: ${String(d.code)}`); load(); } }}>{r.code ? "Change code" : "Create code"}</button>
        {r.link ? <><a href={r.link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center px-2 font-semibold underline">Open link</a><button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => void navigator.clipboard.writeText(r.link!).then(() => setNotice("Link copied.")).catch(() => setError("Select the code to copy it."))}>Copy link</button></> : null}
        {r.code ? <button type="button" disabled={busy} className="min-h-11 px-2 font-semibold underline" onClick={async () => { if (!window.confirm(`Remove ${r.name}'s code and sign them out everywhere?`)) return; if (await post("/api/trip-identity/members", { action: "revoke", travelerId: r.travelerId })) load(); }}>Remove code</button> : null}
        <button type="button" disabled={busy} className="min-h-11 px-2 font-semibold underline" onClick={async () => { const name = window.prompt("Name shown in the trip chat", r.name); if (name && name !== r.name && await post("/api/trip-identity/members", { action: "rename", memberId: r.id, name })) load(); }}>Rename</button>
      </div>
    </li>)}</ul>

    <div className="mt-4 border-t border-slate-200 pt-3">
      <h4 className="font-semibold">Same person, several names?</h4>
      <p className="mt-1 text-xs leading-5 text-slate-600">Before 30 November each device joined the chat as a new person, and older conversations were set aside. Choose who is who to bring their messages together. You can undo a merge for 30 days.</p>
      {dupes === null ? <button type="button" disabled={busy} onClick={() => void findDupes()} className="mt-2 min-h-11 px-2 font-semibold underline">Look for duplicates</button> : <>
        {dupes.length === 0 ? <p className="mt-2 text-xs">No duplicates found.</p> : <fieldset className="mt-2 space-y-1"><legend className="text-xs font-semibold">Merge these…</legend>{dupes.map((c) => <label key={c.memberId} className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={picked.includes(c.memberId)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, c.memberId] : p.filter((x) => x !== c.memberId))} />
          <span>{c.rosterName ?? c.names.join(" / ") ?? "Unknown"} · {c.messages} message{c.messages === 1 ? "" : "s"}{c.source !== "current" ? " · older chat" : ""}{c.last ? ` · last ${new Date(c.last).toLocaleDateString()}` : ""}</span>
        </label>)}</fieldset>}
        {dupes.length ? <label className="mt-2 block text-xs font-semibold">…into<select value={into} onChange={(e) => setInto(e.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border px-2"><option value="">Choose the person to keep</option>{active.map((r) => <option key={r.id} value={r.id}>{r.name}{r.role === "organizer" ? " (organizer)" : ""}</option>)}</select></label> : null}
        {dupes.length ? <button type="button" disabled={busy || !into || !picked.length || picked.includes(into)} className="mt-2 min-h-11 rounded-lg bg-[var(--navy)] px-3 font-semibold text-white disabled:opacity-50" onClick={async () => { const d = await post("/api/trip-identity/merge", { from: picked, into }); if (d) { setPicked([]); setInto(""); setNotice("Merged. You can undo this for 30 days."); await findDupes(); load(); } }}>Merge</button> : null}
        {merges.length ? <ul className="mt-3 space-y-1 text-xs">{merges.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-2">
          <span>{new Date(m.at).toLocaleString()} · {m.from.length} merged{m.retired.length ? ` (${m.retired.map((x) => x.name).join(", ")})` : ""}{m.undoneAt ? " · undone" : ""}</span>
          {m.canUndo ? <button type="button" disabled={busy} className="min-h-11 px-2 font-semibold underline" onClick={async () => { if (await post("/api/trip-identity/merge/undo", { mergeId: m.id })) { setNotice("Merge undone."); await findDupes(); load(); } }}>Undo</button> : null}
        </li>)}</ul> : null}
      </>}
    </div>
    {notice ? <p role="status" className="mt-2 text-xs">{notice}</p> : null}
    {error ? <p role="alert" className="mt-2 text-xs text-red-700">{error}</p> : null}
  </section>;
}
