"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTripLang } from "@/components/companion/trip-lang";
import { fill } from "@/lib/trip-page-copy";
import { Icon } from "@/components/icons/Icon";
import { WALLET_COPY } from "@/lib/trip-wallet-copy";
import TravelDocumentPreview, { preparePdfViewer } from "@/components/companion/TravelDocumentPreview";
import { listPersonalDocuments, personalWalletScope, removePersonalDocument, savePersonalDocument, type PersonalTravelDocument } from "@/lib/personal-travel-wallet";

type AccountWallet = { available?: boolean; signedIn?: boolean; files?: Array<{ id: string; name: string; kind: string; type: string; savedAt: string }> };
async function uploadToAccount(document: PersonalTravelDocument, share?: string): Promise<void> {
  const response = await fetch("/api/account/wallet", { method: "POST", body: document.blob, headers: {
    ...(share ? { "x-wallet-share": share } : {}),
    "Content-Type": document.blob.type || "application/octet-stream", "x-wallet-scope": document.scope, "x-wallet-id": document.id,
    "x-wallet-name": encodeURIComponent(document.name), "x-wallet-kind": encodeURIComponent(document.kind), "x-wallet-saved-at": document.savedAt,
  } });
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || "The file was not saved to your account.");
}
/**
 * Bring this device and the account into line: files on the account but not
 * here are downloaded (so they open offline); files saved here before signing
 * in go up once; a file that was on the account and has gone was removed on
 * another device, so it goes here too.
 */
async function syncWithAccount(scope: string, local: PersonalTravelDocument[], files: NonNullable<AccountWallet["files"]>, share?: string): Promise<PersonalTravelDocument[]> {
  const via = share ? `&share=${encodeURIComponent(share)}` : "";
  const onAccount = new Set(files.map((file) => file.id));
  const rows: PersonalTravelDocument[] = [];
  for (const document of local) {
    if (document.synced && !onAccount.has(document.id)) { await removePersonalDocument(document.id).catch(() => {}); continue; }
    if (!document.synced) {
      try { await uploadToAccount(document, share); document.synced = true; await savePersonalDocument(document); } catch { /* stays on this device */ }
    }
    rows.push(document);
  }
  const here = new Set(local.map((document) => document.id));
  for (const file of files) {
    if (here.has(file.id)) continue;
    try {
      const response = await fetch(`/api/account/wallet?scope=${scope}&id=${file.id}${via}`, { cache: "no-store" });
      if (!response.ok) continue;
      const blob = new Blob([await response.arrayBuffer()], { type: file.type });
      const document: PersonalTravelDocument = { id: file.id, scope, name: file.name, kind: file.kind, savedAt: file.savedAt, blob, synced: true };
      await savePersonalDocument(document);
      rows.push(document);
    } catch { /* try again next time the wallet opens */ }
  }
  return rows.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/** Private files: on this device, and on the traveler's own account when they
 *  are logged in. They never become attachments on the shared trip. */
/** `share`: this traveler's door, when they came in with a personal code — their files then follow the code. */
export default function PersonalTravelWallet({ tripKey, share }: { tripKey: string; share?: string }) {
  const via = share ? `&share=${encodeURIComponent(share)}` : "";
  const inputId = useId();
  const lang = useTripLang();
  const wc = WALLET_COPY[lang];
  const picker = useRef<HTMLInputElement>(null);
  // Server messages are English; other languages show the translated fallback.
  const said = (problem: unknown, fallback: string) => lang === "en" && problem instanceof Error && problem.message ? problem.message : fallback;
  const [scope, setScope] = useState("");
  const [ready, setReady] = useState(false);
  const [reload, setReload] = useState(0);
  const [documents, setDocuments] = useState<PersonalTravelDocument[]>([]);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("Boarding pass");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(!tripKey.startsWith("sample:"));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<PersonalTravelDocument | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  // "device" until the account answers; "account" when signed in and the
  // account copy works; "signed-out" when logging in would add it.
  const [mode, setMode] = useState<"device" | "account" | "signed-out">("device");
  const sample = tripKey.startsWith("sample:");
  useEffect(() => {
    let active = true;
    void personalWalletScope(tripKey).then(async (key) => ({ key, rows: await listPersonalDocuments(key) })).then(async ({ key, rows }) => {
      if (!active) return;
      setScope(key); setDocuments(rows); setReady(true);
      if (sample) return;
      setSyncing(true);
      try {
        const response = await fetch(`/api/account/wallet?scope=${key}${via}`, { cache: "no-store" });
        const account = await response.json() as AccountWallet;
        if (!active || !response.ok || !account.available) return;
        if (!account.signedIn) { setMode("signed-out"); return; }
        setMode("account");
        const synced = await syncWithAccount(key, rows, account.files ?? [], share);
        if (active) setDocuments(synced);
      } catch { /* the device copy still works */ }
      finally { if (active) setSyncing(false); }
    }).catch(() => { if (active) { setReady(true); setSyncing(false); setError(wc.errOpen); } });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripKey, sample, reload, via, share]);
  useEffect(() => {
    const reconnect = () => { if (!busy && !syncing) setReload((value) => value + 1); };
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [busy, syncing]);

  async function add(file: File) {
    setBusy(true); setError(""); setNotice("");
    try {
      const document: PersonalTravelDocument = { id: crypto.randomUUID(), scope, name: file.name, kind, savedAt: new Date().toISOString(), blob: file };
      await savePersonalDocument(document);
      setDocuments((rows) => [document, ...rows]);
      if (mode === "account") {
        try { await uploadToAccount(document, share); document.synced = true; await savePersonalDocument(document); setDocuments((rows) => rows.map((row) => row.id === document.id ? { ...document } : row)); }
        catch (problem) { setNotice(fill(wc.savedDeviceProblem, { problem: said(problem, wc.noAccountSave) })); return; }
      }
      if (file.type === "application/pdf") {
        try { await preparePdfViewer(); }
        catch { setNotice(wc.pdfOffline); return; }
      }
      setNotice(mode === "account" ? wc.savedBoth : wc.savedDevice);
    } catch (problem) { setError(said(problem, wc.errSaved)); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    setBusy(true); setError("");
    try {
      if (mode === "account") {
        const response = await fetch(`/api/account/wallet?scope=${scope}&id=${id}${via}`, { method: "DELETE" });
        if (!response.ok) throw new Error("account");
      }
      await removePersonalDocument(id); setDocuments((rows) => rows.filter((row) => row.id !== id)); setRemoveId(null); }
    catch { setError(wc.errRemove); }
    finally { setBusy(false); }
  }
  // The card is the first thing on the Wallet screen (app 2.0.7): its title, then two icon buttons: refresh and Add (the one way to add a file).
  const iconButton = "grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-50";
  return <section aria-labelledby={`${inputId}-heading`} data-testid="personal-wallet" className="rounded-3xl border border-stone-200 bg-white p-4 text-[#15204A]">
    <div className="flex items-center justify-between gap-2"><h2 id={`${inputId}-heading`} className="min-w-0 text-lg font-semibold">{wc.personal}</h2><div className="flex shrink-0 items-center gap-2">
      {!sample && <button type="button" data-testid="wallet-refresh" aria-label={wc.refresh} title={wc.refresh} disabled={busy || syncing || !ready} onClick={() => { setSyncing(true); setReload((value) => value + 1); }} className={iconButton + " border border-stone-200 bg-white text-[#15204A]"}><Icon name="refresh" className={"size-5" + (syncing ? " animate-spin" : "")} strokeWidth={2} /></button>}
      <button type="button" data-testid="wallet-choose-file" aria-label={wc.addDoc} title={wc.addDoc} aria-describedby={`${inputId}-add`} disabled={busy || syncing || !scope} onClick={() => picker.current?.click()} className={iconButton + " bg-[#15204A] text-white"}><Icon name="plus" className="size-5" strokeWidth={2.2} /></button>
    </div></div>
    <p dir="auto" className="mt-2 text-sm leading-6 text-stone-600">{mode === "account" ? wc.descAccount : wc.descDevice}</p>
    {mode === "signed-out" ? <p dir="auto" className="mt-2 text-sm leading-6 text-stone-600"><a href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/app" : window.location.pathname)}`} className="font-semibold underline underline-offset-4">{wc.logIn}</a>{wc.logInTail}</p> : null}
    <label htmlFor={`${inputId}-kind`} className="mt-4 block text-sm font-semibold">{wc.docType}</label>
    <select id={`${inputId}-kind`} value={kind} onChange={(event) => setKind(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3">
      {["Boarding pass", "Hotel confirmation", "Entry ticket", "Other travel document"].map((label) => <option key={label} value={label}>{wc.kinds[label]}</option>)}
    </select>
    <p id={`${inputId}-add`} dir="auto" className="mt-2 text-xs text-stone-600">{wc.add}</p>
    <input ref={picker} id={inputId} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" tabIndex={-1} aria-hidden="true" disabled={busy || syncing || !scope} className="hidden" onChange={(event) => {
      const file = event.target.files?.[0]; event.target.value = ""; if (file) void add(file);
    }} />
    <p role="status" dir="auto" className="mt-2 text-sm leading-6">{busy ? wc.saving : syncing ? wc.checking : notice}</p>
    {error ? <p role="alert" dir="auto" className="mt-2 text-sm text-red-800">{error}</p> : null}
    {documents.length > 0 && <label className="mt-3 block text-sm font-semibold">{wc.find}<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={wc.findPh} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"/></label>}
    {query.trim() && documents.length > 0 && !documents.some(document => (document.name + " " + document.kind).toLowerCase().includes(query.trim().toLowerCase())) && <p className="mt-2 text-sm text-slate-600">{wc.noMatch}</p>}
    <h3 className="mt-4 text-sm font-bold">Trip documents</h3>
    <h3 className="mt-4 text-sm font-bold">My private files</h3>
    {documents.length ? <ul className="mt-3 divide-y divide-stone-200">{documents.filter(document => (document.name + " " + document.kind).toLowerCase().includes(query.trim().toLowerCase())).map((document) => <li key={document.id} className="py-3">
      <p dir="auto" className="text-xs font-semibold text-stone-600">{wc.kinds[document.kind] ?? document.kind} · {document.synced ? wc.savedAccount : wc.onDevice} · {wc.availableOffline}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 break-all"><button type="button" onClick={() => setPreview(document)} className="inline-flex min-h-11 items-center text-start font-semibold underline underline-offset-4"><bdi>{document.name}</bdi></button><button type="button" data-testid="wallet-remove" disabled={busy || syncing} onClick={() => setRemoveId(document.id)} aria-label={fill(wc.removeNamed, { name: document.name })} title={wc.remove} className="grid size-11 shrink-0 place-items-center rounded-full text-[#15204A] hover:bg-stone-100 disabled:opacity-50"><Icon name="trash" className="size-5" strokeWidth={2} /></button></div>
      {removeId === document.id ? <div className="mt-2 rounded-xl bg-stone-50 p-3 text-sm"><p dir="auto">{wc.removeQ}</p><div className="mt-1 flex gap-4"><button type="button" disabled={busy || syncing} onClick={() => void remove(document.id)} className="min-h-11 font-semibold text-red-800">{wc.removeFile}</button><button type="button" onClick={() => setRemoveId(null)} className="min-h-11">{wc.keepIt}</button></div></div> : null}
    </li>)}</ul> : ready ? <p className="mt-2 text-sm text-stone-600">{error ? "" : wc.nothing}</p> : <p role="status" className="mt-2 text-sm text-stone-600">{wc.opening}</p>}
    {preview ? <TravelDocumentPreview key={preview.id} document={preview} onClose={() => setPreview(null)} /> : null}
  </section>;
}
