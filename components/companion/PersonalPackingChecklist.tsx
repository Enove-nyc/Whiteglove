"use client";

import { useEffect, useState } from "react";
import { PACKING_BASICS } from "@/data/packing-basics";
import { useTripLang } from "@/components/companion/trip-lang";
import { PACKING_COPY, WALLET_COPY } from "@/lib/trip-wallet-copy";

export default function PersonalPackingChecklist({ scope, preview }: { scope: string; preview: boolean }) {
  const lang = useTripLang();
  const wc = WALLET_COPY[lang];
  const pc = lang === "en" ? null : PACKING_COPY[lang];
  const storageKey = "wg-personal-packing:" + scope;
  const [checked, setChecked] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const data = preview ? [] : JSON.parse(localStorage.getItem(storageKey) || "[]");
        if (Array.isArray(data)) setChecked(data.filter(x => typeof x === "string"));
      } catch { setError(true); }
      setReady(true);
    });
    return () => { active = false; };
  }, [storageKey, preview]);
  function toggle(id: string) {
    const next = checked.includes(id) ? checked.filter(x => x !== id) : [...checked, id];
    setChecked(next);
    if (!preview) try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { setError(true); }
  }
  return <details className="rounded-xl border border-slate-200 bg-white">
    <summary className="cursor-pointer px-4 py-4 font-semibold">{wc.packing} · <bdi>{checked.length}/{PACKING_BASICS.length}</bdi></summary>
    <div className="space-y-4 border-t border-slate-100 p-4">
      <p className="text-sm text-slate-600">{preview ? wc.packingSample : wc.packingPersonal}</p>
      {error && <p role="alert" className="text-sm text-red-800">{wc.packingError}</p>}
      {[...new Set(PACKING_BASICS.map(x => x.category))].map(category => <section key={category}><h3 className="mb-1 font-semibold">{pc?.categories[category] ?? category}</h3>{PACKING_BASICS.filter(x => x.category === category).map(item => <label key={item.id} className="flex min-h-11 items-center gap-3 border-b border-slate-100 py-1 text-sm"><input type="checkbox" disabled={!ready} checked={checked.includes(item.id)} onChange={() => toggle(item.id)} className="size-5 shrink-0 accent-[#15204A]"/>{pc?.items[item.id] ?? item.label}</label>)}</section>)}
      <button type="button" onClick={() => {setChecked([]); if (!preview) try {localStorage.removeItem(storageKey);} catch { setError(true); } }} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold">{wc.packingReset}</button>
    </div>
  </details>;
}
