"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PACKING_BASICS } from "@/data/packing-basics";
import { useTripLang } from "@/components/companion/trip-lang";
import { PACKING_COPY, WALLET_COPY } from "@/lib/trip-wallet-copy";

/** Icon-only packing buttons (Avraham: icons, not text). The words stay as the accessible name, in en, es and he. */
function PackingIcon({ name }: { name: "plus" | "pencil" | "trash" }) {
  return <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    {name === "plus" && <><path d="M12 5v14" /><path d="M5 12h14" /></>}
    {name === "pencil" && <><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></>}
    {name === "trash" && <><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></>}
  </svg>;
}

type Tick = { checked: boolean; at: number };
type CustomItem = { id: string; label: string; checked: boolean; updatedAt: number };
type Local = { items: Record<string, Tick>; pending: string[]; custom?: CustomItem[] };
/** Wall-clock time of a tick (module level, so render stays pure). */
const stamp = () => Date.now();
type Sync = "local" | "syncing" | "synced" | "pending";
const MAX_CUSTOM = 100;
const MAX_LABEL = 60;

/** Last write wins per item (the same rule as the server, lib/packing-checklist-store.ts). */
function merge(a: Record<string, Tick>, b: Record<string, Tick>): Record<string, Tick> {
  const out = { ...a };
  for (const [id, t] of Object.entries(b)) if (!out[id] || t.at > out[id].at) out[id] = t;
  return out;
}

/**
 * The traveler's own packing checklist. With a trip code it syncs both ways with the travel app through
 * POST /api/trip-group/packing; this device keeps a copy (works offline) and a queue of changes to send.
 * Travelers can also add, rename, check off and delete up to 100 of their own personal items.
 */
export default function PersonalPackingChecklist({ scope, preview, code }: { scope: string; preview: boolean; code?: string }) {
  const lang = useTripLang();
  const wc = WALLET_COPY[lang];
  const pc = lang === "en" ? null : PACKING_COPY[lang];
  const legacyKey = "wg-personal-packing:" + scope;
  const storageKey = "wg-packing-v2:" + scope;
  const live = Boolean(code) && !preview;
  const [items, setItems] = useState<Record<string, Tick>>({});
  const [customItems, setCustomItems] = useState<CustomItem[]>([]);
  const [newLabel, setNewLabel] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [customBusy, setCustomBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [sync, setSync] = useState<Sync>(live ? "syncing" : "local");
  const local = useRef<Local>({ items: {}, pending: [], custom: [] });
  const busy = useRef(false);
  const again = useRef<() => void>(() => {});

  const save = useCallback((next: Local) => {
    const normalized: Local = { items: next.items, pending: next.pending, custom: next.custom ?? local.current.custom ?? [] };
    local.current = normalized; setItems(normalized.items); setCustomItems(normalized.custom ?? []);
    if (!preview) try { localStorage.setItem(storageKey, JSON.stringify(normalized)); } catch { setError(true); }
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
      const data = await res.json() as { items?: Record<string, Tick>; customItems?: CustomItem[] };
      const still = local.current.pending.filter((id) => !pending.includes(id) || local.current.items[id]?.at !== changes.find((c) => c.id === id)?.at);
      save({ items: merge(local.current.items, data.items ?? {}), pending: still, custom: Array.isArray(data.customItems) ? data.customItems : (local.current.custom ?? []) });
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
        if (saved && saved.items) save({ items: saved.items, pending: Array.isArray(saved.pending) ? saved.pending : [], custom: Array.isArray(saved.custom) ? saved.custom : [] });
        else {
          // One-time migration of the device-only list: each tick becomes a change to send.
          const old = JSON.parse(localStorage.getItem(legacyKey) || "[]");
          const ids = Array.isArray(old) ? old.filter((x): x is string => typeof x === "string" && PACKING_BASICS.some((b) => b.id === x)) : [];
          const at = stamp();
          save({ items: Object.fromEntries(ids.map((id) => [id, { checked: true, at }])), pending: live ? ids : [], custom: [] });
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

  async function mutateCustom(payload: Record<string, unknown>, localUpdate: (prev: CustomItem[]) => CustomItem[]) {
    setCustomError(null);
    if (!live) {
      save({ items: local.current.items, pending: local.current.pending, custom: localUpdate(local.current.custom ?? []) });
      return true;
    }
    setCustomBusy(true);
    try {
      const res = await fetch("/api/trip-group/packing", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ code, ...payload }) });
      const data = await res.json().catch(() => ({})) as { customItems?: CustomItem[]; error?: string };
      if (!res.ok) { setCustomError(data.error || wc.packingActionError); return false; }
      if (Array.isArray(data.customItems)) save({ items: local.current.items, pending: local.current.pending, custom: data.customItems });
      return true;
    } catch { setCustomError(wc.packingActionError); return false; }
    finally { setCustomBusy(false); }
  }

  async function onAddCustom(e: React.FormEvent) {
    e.preventDefault();
    const clean = newLabel.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL);
    if (!clean) return;
    if (customItems.length >= MAX_CUSTOM) { setCustomError(wc.packingLimit); return; }
    const now = stamp();
    const localId = "u" + now.toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    const ok = await mutateCustom({ action: "add-custom", label: clean, updatedAt: now }, (prev) => [...prev, { id: localId, label: clean, checked: false, updatedAt: now }]);
    if (ok) setNewLabel("");
  }

  async function onToggleCustom(item: CustomItem) {
    const now = stamp();
    await mutateCustom({ action: "toggle-custom", id: item.id, checked: !item.checked, updatedAt: now }, (prev) => prev.map((x) => (x.id === item.id ? { ...x, checked: !x.checked, updatedAt: now } : x)));
  }

  async function onSaveRename(id: string) {
    const clean = editLabel.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL);
    if (!clean) return;
    const now = stamp();
    const ok = await mutateCustom({ action: "rename-custom", id, label: clean, updatedAt: now }, (prev) => prev.map((x) => (x.id === id ? { ...x, label: clean, updatedAt: now } : x)));
    if (ok) { setEditingId(null); setEditLabel(""); }
  }

  async function onDeleteCustom(id: string) {
    const now = stamp();
    const ok = await mutateCustom({ action: "delete-custom", id, updatedAt: now }, (prev) => prev.filter((x) => x.id !== id));
    if (ok && editingId === id) { setEditingId(null); setEditLabel(""); }
  }

  const isOn = (id: string) => Boolean(items[id]?.checked);
  const count = PACKING_BASICS.filter((b) => isOn(b.id)).length + customItems.filter((c) => c.checked).length;
  const totalCount = PACKING_BASICS.length + customItems.length;
  const status = !live ? null : sync === "synced" ? wc.packingSynced : sync === "syncing" ? wc.packingSyncing : wc.packingPending;
  return <details className="rounded-xl border border-slate-200 bg-white">
    <summary className="cursor-pointer px-4 py-4 font-semibold">{wc.packing} · <bdi>{count}/{totalCount}</bdi></summary>
    <div className="space-y-4 border-t border-slate-100 p-4">
      <p dir="auto" className="text-sm text-slate-600">{preview ? wc.packingSample : live ? wc.packingShared : wc.packingPersonal}</p>
      <p className="text-sm text-slate-600">{lang === "es" ? "Revise el pronóstico de cada día del viaje antes de hacer la maleta. La lluvia o el frío pueden cambiar lo que lleva." : lang === "he" ? <span lang="he" dir="rtl">בדקו את התחזית לכל יום בטיול לפני האריזה. גשם או קור יכולים לשנות את מה שתיקחו.</span> : "Check the forecast on each trip day before you pack. Rain or cold can change what you bring."}</p>
      {status && <p role="status" data-testid="packing-sync" data-state={sync} dir="auto" className="text-xs font-semibold text-slate-600">{status}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{wc.packingError}</p>}
      <section data-testid="packing-custom-section" className="space-y-2">
        <h3 className="font-semibold">{wc.packingYours}</h3>
        <form onSubmit={onAddCustom} className="flex gap-2">
          <input
            type="text"
            value={newLabel}
            maxLength={MAX_LABEL}
            disabled={!ready || customBusy || customItems.length >= MAX_CUSTOM}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder={wc.packingAddPh}
            aria-label={wc.packingAddPh}
            dir="auto"
            className="min-h-11 flex-1 rounded-lg border border-slate-300 px-3 text-sm"
          />
          <button type="submit" disabled={!ready || customBusy || !newLabel.trim() || customItems.length >= MAX_CUSTOM} aria-label={wc.packingAdd} title={wc.packingAdd} className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg bg-[#15204A] text-white disabled:opacity-50"><PackingIcon name="plus" /></button>
        </form>
        {customError && <p role="alert" className="text-sm text-red-800">{customError}</p>}
        {customItems.length > 0 && <div className="divide-y divide-slate-100">
          {customItems.map((item) => (
            <div key={item.id} className="flex min-h-11 flex-wrap items-center gap-2 py-1 text-sm">
              {editingId === item.id ? (
                <>
                  <input
                    type="text"
                    value={editLabel}
                    maxLength={MAX_LABEL}
                    onChange={(e) => setEditLabel(e.target.value)}
                    dir="auto"
                    className="min-h-10 flex-1 rounded-lg border border-slate-300 px-2 text-sm"
                  />
                  <button type="button" disabled={customBusy || !editLabel.trim()} onClick={() => void onSaveRename(item.id)} className="min-h-10 rounded-lg bg-[#15204A] px-3 text-xs font-semibold text-white">{wc.packingSave}</button>
                  <button type="button" onClick={() => { setEditingId(null); setEditLabel(""); }} className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-semibold">{wc.packingCancel}</button>
                </>
              ) : (
                <>
                  <label className="flex min-h-10 flex-1 items-center gap-3">
                    <input type="checkbox" disabled={!ready || customBusy} checked={item.checked} onChange={() => void onToggleCustom(item)} className="size-5 shrink-0 accent-[#15204A]" />
                    <span dir="auto">{item.label}</span>
                  </label>
                  <button type="button" disabled={customBusy} onClick={() => { setEditingId(item.id); setEditLabel(item.label); setCustomError(null); }} aria-label={wc.packingRename} title={wc.packingRename} className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border border-slate-300 text-[#15204A] disabled:opacity-50"><PackingIcon name="pencil" /></button>
                  <button type="button" disabled={customBusy} onClick={() => void onDeleteCustom(item.id)} aria-label={wc.packingDelete} title={wc.packingDelete} className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border border-slate-300 text-red-800 disabled:opacity-50"><PackingIcon name="trash" /></button>
                </>
              )}
            </div>
          ))}
        </div>}
      </section>
      {[...new Set(PACKING_BASICS.map(x => x.category))].map(category => <section key={category}><h3 className="mb-1 font-semibold">{pc?.categories[category] ?? category}</h3>{PACKING_BASICS.filter(x => x.category === category).map(item => <label key={item.id} className="flex min-h-11 items-center gap-3 border-b border-slate-100 py-1 text-sm"><input type="checkbox" disabled={!ready} checked={isOn(item.id)} onChange={() => change([item.id], (id) => !isOn(id))} className="size-5 shrink-0 accent-[#15204A]"/>{pc?.items[item.id] ?? item.label}</label>)}</section>)}
      <button type="button" onClick={() => change(PACKING_BASICS.filter((b) => items[b.id]).map((b) => b.id), () => false)} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold">{wc.packingReset}</button>
    </div>
  </details>;
}
