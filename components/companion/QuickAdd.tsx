"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { useTripLang } from "./trip-lang";
import { QUICK_ADD_COPY, type QuickAddCopy } from "@/lib/quick-add/copy";
import { localDay } from "@/lib/trip-page-copy";
import { parseLocal, QUICK_KINDS, inRange, type ParseCtx, type QuickDraft, type QuickKind } from "@/lib/quick-add/local-parse";
import { validateDraft } from "@/lib/quick-add/validate";
import { AGE_KEY, regionAllowed, regionFromLocale, aiGate, readAge, type AgeAnswer } from "@/lib/quick-add/eligibility";
import { removeTicketEverywhere } from "@/lib/quick-add/remove-ticket";
import { MAX_PERSONAL_DOCUMENT_BYTES, personalDocumentProblem, personalWalletScope, removePersonalDocument, savePersonalDocument } from "@/lib/personal-travel-wallet";

/**
 * QUICK ADD on the website trip view (web parity with app 2.1.0, server spec §6).
 * Same flow as the app: type it (or say it, where the browser can listen), the
 * server reads it with AI when the 18+ and region rule allows, and the traveler
 * checks and edits every field before Save. Otherwise the plain reader fills in
 * the form. Saved items stay in this browser ("Saved in this browser") until a
 * sync route exists, and show in the day's list marked "Added by you".
 */

export type MyItem = {
  id: string; title: string; kind: QuickKind; date: string; start: string | null; end: string | null;
  place: string; address?: string; lat?: number; lng?: number; notes: string; walletDocId?: string;
  source: "server" | "form"; createdAt: string;
};
type Place = { name: string; address: string; lat: number; lng: number };
type Form = QuickDraft & { place: Place | null };
type Day = { date?: string; dow: string; dom: string };
type Notice = "rateLimited" | "notYet" | "offline" | "failed" | "signin" | "notEligible" | null;

const AI_NOTICE_KEY = "quickadd.aiNotice.v1";
const myItemsKey = (tripKey: string) => "myitems.v1." + tripKey;
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

function readItems(tripKey: string): MyItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(myItemsKey(tripKey)) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && typeof x.date === "string") : [];
  } catch { return []; }
}
function writeItems(tripKey: string, items: MyItem[]) {
  localStorage.setItem(myItemsKey(tripKey), JSON.stringify(items));
  if (!readItems(tripKey).length && items.length) throw new Error("not saved");
}

export function tidyClock(v: string): string {
  const s = v.trim();
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(s) ?? /^(\d{1,2})$/.exec(s);
  if (!m) return s;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  return h <= 23 && min <= 59 ? String(h).padStart(2, "0") + ":" + String(min).padStart(2, "0") : s;
}

function todayIn(zone: string | undefined): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: zone || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}

type SpeechRecognitionLike = { lang: string; interimResults: boolean; onresult: ((e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start(): void };
function speechCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const mergeDrafts = (ai: QuickDraft, local: QuickDraft): QuickDraft => ({
  title: ai.title || local.title,
  kind: ai.kind,
  date: ai.date ?? local.date,
  start: ai.start ?? local.start,
  end: ai.start ? ai.end : local.end,
  placeQuery: ai.placeQuery || local.placeQuery,
  notes: ai.notes,
});

export default function QuickAddSheet(props: Parameters<typeof QuickAddSheetInner>[0] & { open: boolean }) {
  if (!props.open) return null;
  return <QuickAddSheetInner {...props} />;
}

/** The trip's own items for the day, loaded by the parent; this draws the entry, the sheet and the traveler's own items. */
const ticketsLeftKey = (tripKey: string) => "myitems.tickets-left.v1." + tripKey;
function readTicketsLeft(tripKey: string): Record<string, string> {
  try { const v = JSON.parse(localStorage.getItem(ticketsLeftKey(tripKey)) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function writeTicketsLeft(tripKey: string, v: Record<string, string>) {
  try { localStorage.setItem(ticketsLeftKey(tripKey), JSON.stringify(v)); } catch { /* the message already says the ticket is still in the Wallet */ }
}

export function useQuickAddItems(tripKey: string) {
  const [state, setState] = useState<{ key: string; items: MyItem[] } | null>(null);
  const items = state && state.key === tripKey ? state.items : typeof window === "undefined" ? [] : readItems(tripKey);
  const setItems = (next: MyItem[]) => setState({ key: tripKey, items: next });
  return [items, setItems] as const;
}

export function QuickAddButton({ onOpen, label }: { onOpen: () => void; label: string }) {
  return (
    <button type="button" onClick={onOpen} data-testid="quickadd-open" aria-label={label} title={label}
      className="grid size-11 place-items-center rounded-xl border border-[#9FD4B0] bg-white text-[#1F5C3C] hover:bg-[#E3F2E8]">
      <Icon name="sparkle" className="size-5" />
    </button>
  );
}

export function QuickAddDayItems({ items, date, tripKey, walletScope, walletShare, onChange }: { items: MyItem[]; date?: string; tripKey: string; walletScope?: string; walletShare?: string; onChange: (items: MyItem[]) => void }) {
  const lang = useTripLang();
  const t = QUICK_ADD_COPY[lang];
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ticketLeft, setTicketLeft] = useState<Record<string, string>>(() => readTicketsLeft(tripKey));
  const mine = useMemo(() => items.filter((m) => m.date === date).sort((a, b) => (a.start || "99:99").localeCompare(b.start || "99:99")), [items, date]);
  if (!mine.length && !Object.keys(ticketLeft).length) return null;
  async function remove(item: MyItem) {
    setError(null);
    // App 2.1.2 (NAT-058): the item goes first, then its attached ticket, so a failed item write can never leave the ticket gone.
    const before = readItems(tripKey);
    try {
      localStorage.setItem(myItemsKey(tripKey), JSON.stringify(before.filter((x) => x.id !== item.id)));
      if (readItems(tripKey).some((x) => x.id === item.id)) throw new Error("not removed");
    } catch {
      if (readItems(tripKey).some((x) => x.id === item.id)) { setError(t.removeFailed); return; }
    }
    setConfirm(null);
    onChange(readItems(tripKey));
    if (!item.walletDocId) return;
    try {
      await removeTicketEverywhere(item.walletDocId, walletScope || "trip:" + tripKey, walletShare);
      return;
    } catch { /* checked below */ }
    // The ticket couldn't be removed and is still in the Wallet: put the item back so nothing is removed.
    try {
      const cur = readItems(tripKey);
      if (!cur.some((x) => x.id === item.id)) {
        const at = before.findIndex((x) => x.id === item.id);
        const out = [...cur];
        out.splice(Math.min(at < 0 ? out.length : at, out.length), 0, item);
        localStorage.setItem(myItemsKey(tripKey), JSON.stringify(out));
      }
      if (readItems(tripKey).some((x) => x.id === item.id)) { onChange(readItems(tripKey)); setError(t.ticketRemoveFailed); return; }
    } catch { /* fall through: the item stays removed */ }
    // The item stays removed and the screen says the ticket is still in the Wallet, with a retry.
    const left = { ...readTicketsLeft(tripKey), [item.id]: item.walletDocId };
    writeTicketsLeft(tripKey, left);
    setTicketLeft(left);
    onChange(readItems(tripKey));
    setError(t.itemRemovedTicketLeft);
  }
  async function retryTicket(itemId: string) {
    const docId = ticketLeft[itemId];
    if (!docId) return;
    try { await removeTicketEverywhere(docId, walletScope || "trip:" + tripKey, walletShare); } catch { setError(t.itemRemovedTicketLeft); return; }
    const left = { ...readTicketsLeft(tripKey) };
    delete left[itemId];
    writeTicketsLeft(tripKey, left);
    setTicketLeft(left);
    setError(null);
  }
  return (
    <div className="mt-3 space-y-2" data-testid="quickadd-mine">
      {mine.map((item) => (
        <article key={item.id} data-quickadd-item={item.id} className="scroll-mb-[calc(6.5rem+env(safe-area-inset-bottom))] rounded-xl border border-dashed border-[#9FD4B0] bg-white p-3.5">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-600">
                <span dir="ltr">{item.start ? item.start + (item.end ? "–" + item.end : "") : t.anyTime}</span>
                <span className="rounded-full bg-[var(--accent-tint)] px-2 py-0.5 text-xs text-[var(--accent-tint-text)]">{t.mine}</span>
              </p>
              <p dir="auto" className="mt-1 text-[15px] font-bold leading-snug">{item.title}</p>
              {(item.place || item.address) && <p dir="auto" className="mt-1 text-sm text-slate-600">{item.place || item.address}</p>}
              {item.notes && <p dir="auto" className="mt-1 text-sm text-slate-600">{item.notes}</p>}
            </div>
            <button type="button" onClick={() => setConfirm(item.id)} className="min-h-11 shrink-0 rounded-lg px-2 text-sm font-semibold text-[#1F5C3C] underline" data-testid="quickadd-remove">{t.remove}</button>
          </div>
          {confirm === item.id && (
            <div className="mt-2 rounded-lg bg-slate-50 p-3 text-sm" role="alertdialog" aria-label={t.removeTitle}>
              <p className="font-semibold">{t.removeTitle}</p>
              <p className="text-slate-600">{item.walletDocId ? t.removeBodyTicket : t.removeBody}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => void remove(item)} className="min-h-11 rounded-lg bg-[#15204A] px-3 font-semibold text-white" data-testid="quickadd-remove-confirm">{t.remove}</button>
                <button type="button" onClick={() => setConfirm(null)} className="min-h-11 rounded-lg border border-slate-300 px-3 font-semibold">{t.cancel}</button>
              </div>
            </div>
          )}
        </article>
      ))}
      {Object.keys(ticketLeft).length > 0 && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status" data-testid="quickadd-ticket-left">
        <p>{t.itemRemovedTicketLeft}</p>
        {Object.keys(ticketLeft).map((id) => <button key={id} type="button" onClick={() => void retryTicket(id)} className="mt-2 min-h-11 rounded-lg border border-amber-300 bg-white px-3 font-semibold" data-testid="quickadd-retry-ticket">{t.retryTicket}</button>)}
      </div>}
      {error && error !== t.itemRemovedTicketLeft && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}

function QuickAddSheetInner({ onClose, tripKey, shareId, sample, days, defaultDate, timeZone, near, walletScope, onSaved }: {
  onClose: () => void; tripKey: string; shareId: string; sample: boolean; days: Day[]; defaultDate: string | null;
  timeZone?: string; near: { lat: number; lng: number } | null; walletScope?: string; onSaved: (items: MyItem[]) => void;
}) {
  const lang = useTripLang();
  const t: QuickAddCopy = QUICK_ADD_COPY[lang];
  const rtl = lang === "he";
  const dated = useMemo(() => days.filter((d): d is Day & { date: string } => !!d.date), [days]);
  const ctx: ParseCtx = useMemo(() => ({
    start: dated[0]?.date ?? "", end: dated[dated.length - 1]?.date ?? "", today: todayIn(timeZone),
    timeZone: timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", lang,
  }), [dated, timeZone, lang]);

  const [phase, setPhase] = useState<"input" | "gate" | "reading" | "review" | "saved">("input");
  const [scope, setScope] = useState<"only-me" | "group">("only-me");
  async function suggest() {
    if (!form) return;
    const res = await fetch("/api/trip-group/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: shareId, title: form.title, dayDate: form.date || undefined, time: form.start || undefined, scope: "group" }) }).catch(() => null);
    setNote({ text: res?.ok ? "Suggested to the group." : "Could not send that suggestion.", ok: Boolean(res?.ok) });
  }

  const [text, setText] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [source, setSource] = useState<"server" | "form">("form");
  const [notice, setNotice] = useState<Notice>(null);
  const [outside, setOutside] = useState(false);
  const stored = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  const [age, setAge] = useState<AgeAnswer>(() => readAge(stored(AGE_KEY)));
  const [region] = useState(() => regionAllowed({ deviceRegion: regionFromLocale(navigator.language), simCountry: null }));
  const [aiSeen, setAiSeen] = useState(() => stored(AI_NOTICE_KEY) === "1");
  const [details, setDetails] = useState(false);
  const [voice, setVoice] = useState(() => !!speechCtor());
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [placesNote, setPlacesNote] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const gate = aiGate(region, age);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const review = (draft: QuickDraft, src: "server" | "form", n: Notice, outsideTrip: boolean) => {
    setForm({ ...draft, date: draft.date ?? (outsideTrip ? null : defaultDate), place: null });
    setSource(src); setNotice(n); setOutside(outsideTrip && !draft.date);
    setPhase("review");
    if (src === "server" && !aiSeen) { setAiSeen(true); try { localStorage.setItem(AI_NOTICE_KEY, "1"); } catch { /* shown again next time */ } }
  };

  const read = useCallback(async (g = gate) => {
    const s = text.trim();
    if (!s || busy) return;
    if (g === "ask") { setPhase("gate"); return; }
    const local = parseLocal(s, ctx);
    if (g !== "on") { review(local.draft, "form", null, local.outsideTrip); return; }
    setBusy(true); setPhase("reading");
    let n: Notice = "failed";
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      const res = await fetch("/api/quick-add/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        signal: controller.signal,
        body: JSON.stringify({
          text: s.slice(0, 300), trip: shareId, start: ctx.start, end: ctx.end, today: ctx.today, timeZone: ctx.timeZone, locale: lang,
          eligibility: { ageConfirmed18: true, deviceRegion: regionFromLocale(navigator.language), simCountry: null },
        }),
      }).finally(() => clearTimeout(timer));
      const data = (await res.json().catch(() => null)) as { item?: unknown; error?: string } | null;
      if (res.ok && data) {
        const v = validateDraft(data.item ?? data, ctx);
        if (v.ok) { setBusy(false); review(mergeDrafts(v.draft, local.draft), "server", null, local.outsideTrip && !v.draft.date); return; }
      } else if (res.status === 429) n = "rateLimited";
      else if (res.status === 404 || res.status === 501) n = "notYet";
      else if (data?.error === "not_eligible") n = "notEligible";
      else if (res.status === 401 || res.status === 403) n = "signin";
    } catch {
      n = typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "failed";
    }
    setBusy(false);
    review(local.draft, "form", n, local.outsideTrip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, busy, gate, ctx, shareId, lang]);

  function answerAge(a: "yes" | "no") {
    setAge(a);
    try { localStorage.setItem(AGE_KEY, a); } catch { /* asked again next time */ }
    void read(a === "yes" ? "on" : "off");
  }
  function changeAge() {
    setAge(null);
    try { localStorage.removeItem(AGE_KEY); } catch { /* the question shows anyway */ }
  }
  function formOnly() {
    const p = parseLocal(text, ctx);
    review(p.draft, "form", null, p.outsideTrip);
  }
  function speak() {
    const Ctor = speechCtor();
    if (!Ctor) { setVoice(false); return; }
    const rec = new Ctor();
    rec.lang = lang === "he" ? "he-IL" : lang === "es" ? "es-ES" : "en-US";
    rec.interimResults = false;
    rec.onresult = (e) => { const said = e.results[0]?.[0]?.transcript; if (said) setText(said.slice(0, 300)); };
    rec.onerror = () => setNote({ text: t.voiceUnavailable, ok: false });
    try { rec.start(); } catch { setNote({ text: t.voiceUnavailable, ok: false }); }
  }
  async function search() {
    if (!form || searching) return;
    const q = (form.placeQuery || form.title).trim();
    if (q.length < 2) return;
    setSearching(true); setPlacesNote(null);
    try {
      const params = new URLSearchParams({ q, lang });
      if (near) { params.set("lat", near.lat.toFixed(4)); params.set("lng", near.lng.toFixed(4)); }
      const res = await fetch("/api/places/search?" + params.toString(), { credentials: "same-origin" });
      const data = (await res.json().catch(() => null)) as { results?: Place[] } | null;
      if (res.ok && Array.isArray(data?.results)) {
        const list = data!.results!.filter((p) => p && typeof p.name === "string" && p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng)).slice(0, 5);
        setPlaces(list);
        setPlacesNote(list.length ? null : t.placesNone);
      } else {
        setPlaces(null);
        setPlacesNote(res.status === 429 ? t.placesRateLimited : res.status === 404 || res.status === 501 ? t.placesNotYet : res.status === 401 || res.status === 403 ? t.placesSignin : t.placesFailed);
      }
    } catch { setPlaces(null); setPlacesNote(navigator.onLine === false ? t.placesOffline : t.placesFailed); }
    setSearching(false);
  }
  async function pick(f: File | null) {
    setNote(null);
    if (!f) return;
    if (f.size > MAX_PERSONAL_DOCUMENT_BYTES) { setNote({ text: t.tooBig, ok: false }); return; }
    const problem = await personalDocumentProblem(f);
    if (problem) { setNote({ text: t.badType, ok: false }); return; }
    setFile(f);
  }
  async function save() {
    if (!form || busy) return;
    if (sample) { setNote({ text: t.sample, ok: false }); return; }
    const fixed: Form = { ...form, start: form.start ? tidyClock(form.start) : null, end: form.end ? tidyClock(form.end) : null };
    setForm(fixed);
    if (!fixed.title.trim()) { setNote({ text: t.needTitle, ok: false }); return; }
    if (!fixed.date || !inRange(fixed.date, ctx)) { setNote({ text: t.needDay, ok: false }); return; }
    if ((fixed.start && !CLOCK.test(fixed.start)) || (fixed.end && !CLOCK.test(fixed.end)) || (fixed.end && (!fixed.start || fixed.end <= fixed.start))) { setNote({ text: t.badTime, ok: false }); return; }
    setBusy(true); setNote(null);
    let docId: string | undefined;
    try {
      if (file) {
        docId = uuid();
        await savePersonalDocument({ id: docId, scope: await personalWalletScope(walletScope || "trip:" + shareId), name: file.name || fixed.title, kind: "Entry ticket", savedAt: new Date().toISOString(), blob: file });
      }
      const item: MyItem = {
        id: uuid(), title: fixed.title.trim().slice(0, 120), kind: fixed.kind, date: fixed.date, start: fixed.start || null,
        end: fixed.start && fixed.end ? fixed.end : null, place: (fixed.place?.name ?? fixed.placeQuery).trim().slice(0, 200),
        ...(fixed.place ? { address: fixed.place.address, lat: fixed.place.lat, lng: fixed.place.lng } : {}),
        notes: fixed.notes.trim().slice(0, 500), ...(docId ? { walletDocId: docId } : {}), source, createdAt: new Date().toISOString(),
      };
      const next = [...readItems(tripKey).filter((x) => x.id !== item.id), item];
      writeItems(tripKey, next);
      const back = readItems(tripKey);
      if (!back.some((x) => x.id === item.id)) throw new Error("not saved");
      onSaved(back);
      setNote({ text: docId ? t.savedTicket : t.saved, ok: true });
      setPhase("saved");
    } catch {
      if (docId) await removePersonalDocument(docId).catch(() => undefined);
      setNote({ text: t.saveFailed, ok: false });
    }
    setBusy(false);
  }

  const set = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));
  const noticeText = notice ? t[notice] : null;
  const input = "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#292524]";
  const label = "mb-1 block text-xs font-bold uppercase tracking-wide text-[#1F5C3C]";
  const link = "font-semibold text-[#1F5C3C] underline";

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 sm:items-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="quickadd-title" dir={rtl ? "rtl" : "ltr"} lang={lang} data-testid="quickadd-sheet"
        className="max-h-[92dvh] w-full overflow-y-auto overflow-x-hidden rounded-t-3xl bg-[#F7F4EE] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-[#292524] shadow-xl sm:max-w-lg sm:rounded-3xl">
        <div className="mb-3 flex items-center gap-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--accent-tint)]"><Icon name="sparkle" className="size-5 text-[var(--accent-tint-text)]" /></span>
          <h2 id="quickadd-title" className="text-lg font-bold">{t.title}</h2>
          {(phase === "review" || phase === "saved") && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600" data-testid="quickadd-source">{source === "server" ? t.sourceServer : t.sourceForm}</span>}
          <button type="button" onClick={onClose} aria-label={t.close} data-testid="quickadd-close" className="ms-auto grid size-11 place-items-center rounded-xl text-xl hover:bg-[#EFE8DA]">×</button>
        </div>

        {phase === "input" && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t.placeholder} aria-label={t.inputA11y} maxLength={300} data-testid="quickadd-text" dir="auto" autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void read(); } }} className={input} />
              {voice && <button type="button" onClick={speak} aria-label={t.speak} title={t.speak} data-testid="quickadd-mic" className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-300 bg-white">🎤</button>}
              <button type="button" onClick={() => void read()} disabled={!text.trim()} aria-label={t.send} data-testid="quickadd-send" className="min-h-11 shrink-0 rounded-xl bg-[#15204A] px-4 font-semibold text-white disabled:opacity-40">{t.send}</button>
            </div>
            {gate === "off" && (
              <p className="text-sm text-slate-600" data-testid="quickadd-ai-off">{t.aiOff} <button type="button" onClick={changeAge} className={link}>{t.aiChange}</button></p>
            )}
            {(gate === "ask" || (gate === "on" && !aiSeen)) && (
              <p className="text-sm text-slate-600" data-testid="quickadd-ai-notice">{t.aiNotice} <button type="button" onClick={() => setDetails((v) => !v)} className={link} aria-expanded={details}>{t.details}</button></p>
            )}
            {details && <p className="rounded-xl bg-white p-3 text-sm text-slate-600" data-testid="quickadd-ai-details-body">{t.detailsBody}</p>}
            <button type="button" onClick={formOnly} className={link + " min-h-11 text-sm"} data-testid="quickadd-form-only">{t.formOnly}</button>
            {note && <p className="text-sm text-red-700" role="alert">{note.text}</p>}
          </div>
        )}

        {phase === "gate" && (
          <div className="space-y-3" data-testid="quickadd-gate">
            <p className="text-base font-bold">{t.ageQ}</p>
            <p className="text-sm text-slate-600">{t.aiNotice} <button type="button" onClick={() => setDetails((v) => !v)} className={link} aria-expanded={details}>{t.details}</button></p>
            {details && <p className="rounded-xl bg-white p-3 text-sm text-slate-600">{t.detailsBody}</p>}
            <button type="button" onClick={() => answerAge("yes")} data-testid="quickadd-age-yes" className="min-h-12 w-full rounded-xl bg-[#15204A] font-semibold text-white">{t.ageYes}</button>
            <button type="button" onClick={() => answerAge("no")} data-testid="quickadd-age-no" className="min-h-12 w-full rounded-xl border border-[#15204A] font-semibold text-[#15204A]">{t.formOnly}</button>
          </div>
        )}

        {phase === "reading" && <p className="py-8 text-center text-sm text-slate-600" role="status">{t.reading}</p>}

        {(phase === "review" || phase === "saved") && form && (
          <div className="space-y-3">
            {noticeText && <p className="rounded-xl bg-[var(--accent-tint)] p-3 text-sm text-[var(--accent-tint-text)]" data-testid="quickadd-notice">{noticeText}</p>}
            {outside && !form.date && <p className="rounded-xl bg-[var(--accent-tint)] p-3 text-sm text-[var(--accent-tint-text)]" data-testid="quickadd-outside">{t.outside}</p>}
            <fieldset disabled={phase === "saved"} className="min-w-0 space-y-3">
              <div>
                <label className={label} htmlFor="quickadd-title-input">{t.fieldTitle}</label>
                <input id="quickadd-title-input" value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} dir="auto" data-testid="quickadd-title" className={input} />
              </div>
              <div className="flex flex-wrap gap-2" role="radiogroup">
                {QUICK_KINDS.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={form.kind === k} onClick={() => set({ kind: k })} data-testid={"quickadd-kind-" + k}
                    className={"min-h-9 rounded-full border px-3.5 text-sm font-bold " + (form.kind === k ? "border-[#9FD4B0] bg-[#9FD4B0] text-[#15204A]" : "border-slate-300 bg-white text-slate-700")}>{t[k]}</button>
                ))}
              </div>
              <div>
                <span className={label}>{t.fieldDate}</span>
                <div className="flex max-w-full gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label={t.fieldDate}>
                  {dated.map((d) => {
                    const on = form.date === d.date;
                    return (
                      <button key={d.date} type="button" role="radio" aria-checked={on} onClick={() => set({ date: d.date })} data-testid={"quickadd-day-" + d.date}
                        className={"flex h-16 w-[52px] shrink-0 flex-col items-center justify-center rounded-2xl border " + (on ? "border-[#15204A] bg-[#15204A] text-white" : "border-slate-300 bg-white text-[#15204A]")}>
                        <span className="text-[11px] font-bold">{localDay({ ...d, name: "" }, lang).dow}</span><span className="text-xl font-bold">{d.dom}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className={label} htmlFor="quickadd-start">{t.fieldStart}</label>
                  <input id="quickadd-start" value={form.start ?? ""} onChange={(e) => set({ start: e.target.value || null })} placeholder={t.timeHint} dir="ltr" maxLength={5} inputMode="numeric" data-testid="quickadd-start" className={input} />
                </div>
                <div className="flex-1">
                  <label className={label} htmlFor="quickadd-end">{t.fieldEnd}</label>
                  <input id="quickadd-end" value={form.end ?? ""} onChange={(e) => set({ end: e.target.value || null })} placeholder={t.timeHint} dir="ltr" maxLength={5} inputMode="numeric" data-testid="quickadd-end" className={input} />
                </div>
              </div>
              <div>
                <label className={label} htmlFor="quickadd-place">{t.fieldPlace}</label>
                <div className="flex gap-2">
                  <input id="quickadd-place" value={form.place ? form.place.name : form.placeQuery} onChange={(e) => set({ placeQuery: e.target.value, place: null })} maxLength={200} dir="auto" data-testid="quickadd-place"
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }} className={input} />
                  <button type="button" onClick={() => void search()} disabled={searching} aria-label={t.searchPlace} title={t.searchPlace} data-testid="quickadd-search" className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-300 bg-white disabled:opacity-40">⌕</button>
                </div>
                {searching && <p className="mt-2 text-sm text-slate-600" role="status">…</p>}
                {placesNote && <p className="mt-2 text-sm text-slate-600" data-testid="quickadd-places-note">{placesNote}</p>}
                {!!places?.length && (
                  <div className="mt-2 space-y-0.5 rounded-2xl border border-slate-200 bg-white p-1.5" data-testid="quickadd-places">
                    {places.map((p, i) => {
                      const on = form.place?.name === p.name && form.place?.lat === p.lat;
                      return (
                        <button key={p.name + i} type="button" role="radio" aria-checked={on} onClick={() => set({ place: p })} data-testid={"quickadd-place-" + i}
                          className={"block min-h-12 w-full rounded-xl px-2.5 py-2 text-start " + (on ? "bg-[var(--accent-tint)]" : "hover:bg-slate-50")}>
                          <span dir="auto" className="block text-[15px] font-bold text-[#15204A]">{p.name}</span>
                          {p.address && <span dir="auto" className="block text-xs text-slate-600">{p.address}</span>}
                        </button>
                      );
                    })}
                    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" aria-label={t.osmA11y} className="block px-2.5 py-1.5 text-end text-[11px] text-slate-500 underline" data-testid="quickadd-osm">{t.osm}</a>
                  </div>
                )}
              </div>
              <div>
                <label className={label} htmlFor="quickadd-notes">{t.fieldNotes}</label>
                <textarea id="quickadd-notes" value={form.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={500} dir="auto" data-testid="quickadd-notes" className={input + " min-h-11 py-2"} />
              </div>
              {file ? (
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2" data-testid="quickadd-attachment">
                  <span className="min-w-0 flex-1"><span dir="auto" className="block truncate text-sm font-bold text-[#15204A]">{file.name}</span><span className="block text-xs text-slate-600">{t.attachHint}</span></span>
                  <button type="button" onClick={() => setFile(null)} aria-label={t.removeAttach} className="grid size-11 place-items-center rounded-xl">×</button>
                </div>
              ) : (
                <label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold" data-testid="quickadd-attach">
                  {t.attach}
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0] ?? null); e.target.value = ""; }} />
                </label>
              )}
            </fieldset>
            {sample && phase === "review" && <p className="text-sm text-slate-600">{t.sample}</p>}
            {note && <p className={"rounded-xl p-3 text-sm " + (note.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700")} role="status" data-testid="quickadd-note">{note.ok ? "✓ " : ""}{note.text}</p>}
            {phase === "review" && <div className="flex gap-2" role="radiogroup" aria-label="Who sees this">
              <button type="button" role="radio" aria-checked={scope==="only-me"} onClick={() => setScope("only-me")} className={`min-h-11 flex-1 rounded-xl px-3 text-sm font-semibold ${scope==="only-me" ? "bg-[#1F5C3C] text-white" : "border border-slate-300"}`}>Only me</button>
              <button type="button" role="radio" aria-checked={scope==="group"} onClick={() => setScope("group")} className={`min-h-11 flex-1 rounded-xl px-3 text-sm font-semibold ${scope==="group" ? "bg-[#1F5C3C] text-white" : "border border-slate-300"}`}>Suggest to group</button>
            </div>}
            {phase === "review"
              ? <button type="button" onClick={() => void (scope==="group" ? suggest() : save())} disabled={busy || sample} data-testid="quickadd-save" className="min-h-12 w-full rounded-xl bg-[#15204A] font-semibold text-white disabled:opacity-40">{busy ? t.saving : scope==="group" ? "Suggest to group" : t.save}</button>
              : <button type="button" onClick={onClose} data-testid="quickadd-done" className="min-h-12 w-full rounded-xl bg-[#15204A] font-semibold text-white">{t.done}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
