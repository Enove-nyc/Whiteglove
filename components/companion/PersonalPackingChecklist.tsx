"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PACKING_BASICS } from "@/data/packing-basics";
import { useTripLang } from "@/components/companion/trip-lang";
import { PACKING_COPY, WALLET_COPY } from "@/lib/trip-wallet-copy";

type Tick = { checked: boolean; at: number };
type Local = { items: Record<string, Tick>; pending: string[] };
/** Wall-clock time of a tick (module level, so render stays pure). */
const stamp = () => Date.now();
type Sync = "local" | "syncing" | "synced" | "pending";

/** Last write wins per item (the same rule as the server, lib/packing-checklist-store.ts). */
function merge(a: Record<string, Tick>, b: Record<string, Tick>): Record<string, Tick> {
  const out = { ...a };
  for (const [id, t] of Object.entries(b)) if (!out[id] || t.at > out[id].at) out[id] = t;
  return out;
}

/**
 * The traveler's own packing checklist. With a trip code it syncs both ways with the travel app through
 * POST /api/trip-group/packing; this device keeps a copy (works offline) and a queue of changes to send.
 * Ticks saved by the older device-only version are sent up once (the legacy key is cleared after that).
 */
export default function PersonalPackingChecklist({ scope, preview, code }: { scope: string; preview: boolean; code?: string }) {
  const lang = useTripLang();
  const wc = WALLET_COPY[lang];
  const pc = lang === "en" ? null : PACKING_COPY[lang];
  const legacyKey = "wg-personal-packing:" + scope;
  const storageKey = "wg-packing-v2:" + scope;
  const live = Boolean(code) && !preview;
  const [items, setItems] = useState<Record<string, Tick>>({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [sync, setSync] = useState<Sync>(live ? "syncing" : "local");
  const local = useRef<Local>({ items: {}, pending: [] });
  const busy = useRef(false);
  const again = useRef<() => void>(() => {});

  const save = useCallback((next: Local) => {
    local.current = next; setItems(next.items);
    if (!preview) try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { setError(true); }
  }, [preview, storageKey]);

  const push = useCallback(async () => {
    if (!live || busy.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setSync(local.current.pending.length ? "pending" : "synced"); return; }
    busy.current = true; setSync("syncing");
    try {
      const pending = [...local.current.pending];
      const changes = pending.flatMap((id) => local.current.items[id] ? [{ id, checked: local.current.items[id].checked, at: local.current.items[id].at }] : []);
      const res = await fetch("/api/trip-group/packing", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify(changes.length ? { code, action: "set", changes } : { code, action: "get" }) });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json() as { items?: Record<string, Tick> };
      const still = local.current.pending.filter((id) => !pending.includes(id) || local.current.items[id]?.at !== changes.find((c) => c.id === id)?.at);
      save({ items: merge(local.current.items, data.items ?? {}), pending: still });
      try { localStorage.removeItem(legacyKey); } catch { /* nothing to clear */ }
      setSync(still.length ? "pending" : "synced");
      if (still.length) queueMicrotask(() => again.current());
    } catch { setSync("pending"); }
    finally { busy.current = false; }
  }, [live, code, save, legacyKey]);
  useEffect(() => { again.current = () => void push(); }, [push]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        if (preview) { setReady(true); return; }
        const saved = JSON.parse(localStorage.getItem(storageKey) || "null") as Local | null;
        if (saved && saved.items) save({ items: saved.items, pending: Array.isArray(saved.pending) ? saved.pending : [] });
        else {
          // One-time migration of the device-only list: each tick becomes a change to send.
          const old = JSON.parse(localStorage.getItem(legacyKey) || "[]");
          const ids = Array.isArray(old) ? old.filter((x): x is string => typeof x === "string" && PACKING_BASICS.some((b) => b.id === x)) : [];
          const at = stamp();
          save({ items: Object.fromEntries(ids.map((id) => [id, { checked: true, at }])), pending: live ? ids : [] });
        }
      } catch { setError(true); }
      setReady(true);
      void push();
    });
    const online = () => void push();
    window.addEventListener("online", online);
    return () => { active = false; window.removeEventListener("online", online); };
  }, [storageKey, legacyKey, preview, live, save, push]);

  function change(ids: string[], checked: (id: string) => boolean) {
    const at = stamp();
    const next = { ...local.current.items };
    for (const id of ids) next[id] = { checked: checked(id), at };
    save({ items: next, pending: live ? [...new Set([...local.current.pending, ...ids])] : [] });
    void push();
  }
  const isOn = (id: string) => Boolean(items[id]?.checked);
  const count = PACKING_BASICS.filter((b) => isOn(b.id)).length;
  const status = !live ? null : sync === "synced" ? wc.packingSynced : sync === "syncing" ? wc.packingSyncing : wc.packingPending;
  return <details className="rounded-xl border border-slate-200 bg-white">
    <summary className="cursor-pointer px-4 py-4 font-semibold">{wc.packing} · <bdi>{count}/{PACKING_BASICS.length}</bdi></summary>
    <div className="space-y-4 border-t border-slate-100 p-4">
      <p dir="auto" className="text-sm text-slate-600">{preview ? wc.packingSample : live ? wc.packingShared : wc.packingPersonal}</p>
      {status && <p role="status" data-testid="packing-sync" data-state={sync} dir="auto" className="text-xs font-semibold text-slate-600">{status}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{wc.packingError}</p>}
      {[...new Set(PACKING_BASICS.map(x => x.category))].map(category => <section key={category}><h3 className="mb-1 font-semibold">{pc?.categories[category] ?? category}</h3>{PACKING_BASICS.filter(x => x.category === category).map(item => <label key={item.id} className="flex min-h-11 items-center gap-3 border-b border-slate-100 py-1 text-sm"><input type="checkbox" disabled={!ready} checked={isOn(item.id)} onChange={() => change([item.id], (id) => !isOn(id))} className="size-5 shrink-0 accent-[#15204A]"/>{pc?.items[item.id] ?? item.label}</label>)}</section>)}
      <button type="button" onClick={() => change(PACKING_BASICS.filter((b) => items[b.id]).map((b) => b.id), () => false)} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold">{wc.packingReset}</button>
    </div>
  </details>;
}
