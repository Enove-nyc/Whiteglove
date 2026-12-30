"use client";

import { useEffect, useState } from "react";
import type { CompanionDay, CompanionItem } from "@/data/companion-demo";
import { parseLocal, type QuickKind } from "@/lib/quick-add/local-parse";
import { useTripLang } from "./trip-lang";

import { parityCopy, formatLayoverDuration } from "@/lib/trip-parity-copy";
export { parityCopy, formatLayoverDuration };

function toEpochMs(iso?: string | null, fallbackDate?: string | null, hhmm?: string | null): number | null {
  if (iso) {
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) return ms;
  }
  if (fallbackDate && hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (m) {
      const ms = Date.parse(`${fallbackDate}T${m[1].padStart(2, "0")}:${m[2]}:00Z`);
      if (Number.isFinite(ms)) return ms;
    }
  }
  return null;
}

export function layoverBetween(prev: CompanionItem, next: CompanionItem, dayDate?: string) {
  if (prev.kind !== "travel" || next.kind !== "travel") return null;
  if (prev.cancelled || next.cancelled) return null;
  const bothLocal = Boolean(prev.endLocal && next.startLocal);
  const endMs = bothLocal ? toEpochMs(prev.endLocal, dayDate, prev.endTime) : toEpochMs(undefined, dayDate, prev.endTime);
  const startMs = bothLocal ? toEpochMs(next.startLocal, dayDate, next.time) : toEpochMs(undefined, dayDate, next.time);
  if (endMs === null || startMs === null) return null;
  const minutes = Math.round((startMs - endMs) / 60_000);
  if (minutes <= 0 || minutes > 24 * 60) return null;
  return { minutes, tight: minutes < 45 };
}

export function wallClockOf(iso?: string | null): string | null {
  if (!iso) return null;
  const m = /T(\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : null;
}

export function dayLooksEmpty(day: CompanionDay): boolean {
  return day.items.every((item) => item.kind === "rest" || item.kind === "shabbos");
}

export function ShareTripButton({ shareId, locale: langProp, variant = "light" }: { shareId: string; locale?: string; variant?: "light" | "glass" }) {
  const langFromContext = useTripLang();
  const lang = langProp ?? langFromContext;
  const t = parityCopy(lang);
  const [note, setNote] = useState("");
  async function share() {
    const url = `https://www.whitegloveitineraries.com/i/${encodeURIComponent(shareId)}`;
    try {
      if (navigator.share) {
        await navigator.share({ url, title: t.share });
        setNote(t.shared);
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setNote(t.copied);
    } catch {
      setNote(t.failed);
    }
  }
  return (
    <>
      <button type="button" data-testid="share-trip" onClick={() => void share()} aria-label={t.share} title={t.share} style={variant === "glass" ? { width: 44, height: 44, minWidth: 44, minHeight: 44 } : undefined} className={variant === "glass" ? "relative grid h-[44px] w-[44px] !min-h-[44px] !min-w-[44px] aspect-square shrink-0 self-start place-items-center rounded-full border border-white/30 bg-white/18 p-0 leading-none text-[#FBF6EE] backdrop-blur-sm transition hover:bg-white/28 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FBF6EE]" : "relative grid size-12 shrink-0 place-items-center rounded-xl border border-[#E8DCCB] bg-[#FFFCF7] hover:bg-[#EFE8DA]"}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
          <path d="m8.6 13.5 6.8 4" /><path d="m15.4 6.5-6.8 4" />
        </svg>
      </button>
      {note && <span role="status" className="sr-only">{note}</span>}
    </>
  );
}

export function ImportBookingBox({ shareId, tripKey, start, end, timeZone }: { shareId: string; tripKey: string; start?: string; end?: string; timeZone?: string }) {
  const lang = useTripLang();
  const t = parityCopy(lang);
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<{ title: string; kind: QuickKind; date: string; start: string | null; end: string | null; place: string; notes: string } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const hash = window.location.hash.startsWith("#quickadd=") ? window.location.hash.slice("#quickadd=".length) : "";
    const query = new URLSearchParams(window.location.search).get("quickadd") || "";
    const incoming = hash || query;
    if (!incoming) return;
    try { setText(decodeURIComponent(incoming).slice(0, 1200)); } catch { setText(incoming.slice(0, 1200)); }
    setOpen(true);
  }, []);

  async function read() {
    const pasted = text.trim();
    if (!pasted || !start || !end) return;
    setBusy(true);
    setNote("");
    const today = new Date().toISOString().slice(0, 10);
    let item: { title?: string; type?: string; date?: string; startTime?: string; endTime?: string; placeQuery?: string; notes?: string } | null = null;
    try {
      const res = await fetch("/api/quick-add/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: pasted.slice(0, 300), trip: shareId, start, end, today, timeZone: timeZone || "UTC", locale: lang === "es" || lang === "he" ? lang : "en" }),
      });
      if (res.ok) {
        const body = await res.json() as { item?: typeof item };
        item = body.item ?? null;
      }
    } catch { /* local fallback */ }
    if (!item) {
      const local = parseLocal(pasted, { start, end, today, timeZone: timeZone || "UTC", lang: lang === "es" || lang === "he" ? lang : "en" });
      item = { title: local.draft.title, type: local.draft.kind, date: local.draft.date ?? "", startTime: local.draft.start ?? "", endTime: local.draft.end ?? "", placeQuery: local.draft.placeQuery, notes: local.draft.notes };
      setNote(t.importFallback);
    }
    const kind: QuickKind = item.type === "travel" || item.type === "flight" ? "travel" : item.type === "meal" ? "meal" : item.type === "rest" || item.type === "stay" ? "rest" : "sight";
    setDraft({
      title: (item.title || pasted).slice(0, 120),
      kind,
      date: item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : start,
      start: item.startTime || null,
      end: item.endTime || null,
      place: item.placeQuery || "",
      notes: item.notes || "",
    });
    setBusy(false);
  }

  function save() {
    if (!draft) return;
    const key = "myitems.v1." + tripKey;
    let items: unknown[] = [];
    try { const v = JSON.parse(localStorage.getItem(key) || "[]"); if (Array.isArray(v)) items = v; } catch { items = []; }
    const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    items.push({ id, title: draft.title, kind: draft.kind, date: draft.date, start: draft.start, end: draft.end, place: draft.place, notes: draft.notes, source: "form", createdAt: new Date().toISOString() });
    localStorage.setItem(key, JSON.stringify(items));
    setDraft(null);
    setText("");
    setNote(t.importDone);
    window.dispatchEvent(new Event("wg-myitems"));
  }

  return (
    <section data-testid="import-booking" className="rounded-xl border border-slate-200 bg-white p-3">
      <button type="button" data-testid="import-open" aria-expanded={open} aria-label={t.importTitle} title={t.importTitle} onClick={() => setOpen((v) => !v)} className="inline-flex min-h-11 items-center gap-2 rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] px-3 text-sm font-semibold text-[#2E211A]">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>
        <span>{t.importTitle}</span>
      </button>
      {open && <>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t.importPh} aria-label={t.importPh} rows={3} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-base" />
      <div className="mt-2 flex gap-2">
        <button type="button" data-testid="import-parse" disabled={busy || !text.trim()} onClick={() => void read()} className="min-h-11 rounded-lg bg-[#2E211A] px-4 text-sm font-semibold text-white disabled:opacity-40">{t.importParse}</button>
        {draft && <button type="button" data-testid="import-save" onClick={save} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold">{t.importSave}</button>}
      </div>
      {draft && <p dir="auto" className="mt-2 text-sm"><strong>{draft.title}</strong>{draft.date ? ` · ${draft.date}` : ""}{draft.start ? ` · ${draft.start}` : ""}{draft.end ? `–${draft.end}` : ""}</p>}
      {note && <p role="status" className="mt-2 text-xs text-slate-600">{note}</p>}
      </>}
    </section>
  );
}

export function useHiddenDays(code?: string) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [undo, setUndo] = useState<string | null>(null);
  useEffect(() => {
    if (!code || code === "12345678") return;
    let stop = false;
    fetch("/api/trip-group/days", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, action: "get" }) })
      .then((r) => r.ok ? r.json() : null)
      .then((body: { hiddenDays?: string[] } | null) => { if (!stop && body?.hiddenDays) setHidden(body.hiddenDays); })
      .catch(() => undefined);
    return () => { stop = true; };
  }, [code]);
  async function post(action: "removeEmpty" | "restore", day: string) {
    if (!code) return false;
    const res = await fetch("/api/trip-group/days", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, action, day }) });
    if (!res.ok) return false;
    const body = await res.json() as { hiddenDays?: string[] };
    setHidden(body.hiddenDays ?? []);
    return true;
  }
  return { hidden, undo, setUndo, post };
}

export function LayoverPill({ prev, next, dayDate, minutes }: { prev?: CompanionItem; next?: CompanionItem; dayDate?: string; minutes?: number }) {
  const lang = useTripLang();
  const gap = minutes && minutes > 0 ? { minutes, tight: minutes < 45 } : prev && next ? layoverBetween(prev, next, dayDate) : null;
  if (!gap) return null;
  const t = parityCopy(lang);
  const duration = formatLayoverDuration(gap.minutes, lang);
  const label = (gap.tight ? t.tight : t.transfer).replace("{duration}", duration);
  return <p data-testid="layover-pill" className={`rounded-full px-3 py-1 text-center text-xs font-semibold ${gap.tight ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-700"}`}>{label}</p>;
}

