"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The website's "Contact support" form. Posts to POST /api/support, exactly as
 * the app's Settings → Contact support does (docs/support-api-needs.md), so the
 * two land in the same place: the contact inbox and the admin Support screen.
 */
const TYPES = [
  { value: "broken", label: "Something is broken" },
  { value: "idea", label: "An idea" },
  { value: "opinion", label: "My opinion" },
  { value: "other", label: "Something else" },
] as const;
const MAX_PHOTO = 2 * 1024 * 1024;
// The same field look as ContactForm.
const caption = "mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-stone-600";
const inputClass =
  "mt-1.5 w-full rounded-md border border-[var(--gold-light)] bg-white px-3 py-2.5 text-base text-[var(--navy)] shadow-sm focus:border-[var(--gold)] focus:outline-none focus:ring-2 focus:ring-[var(--gold-light)] sm:text-sm";

/** Any photo the browser can show, as a JPEG of at most 2 MB (shrunk when needed). */
async function toJpegDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That file isn't a photo we can read."));
      el.src = url;
    });
    let side = Math.min(2048, Math.max(img.naturalWidth, img.naturalHeight));
    for (let attempt = 0; attempt < 5; attempt++) {
      const scale = side / Math.max(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      if ((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75 <= MAX_PHOTO) return dataUrl;
      side = Math.round(side * 0.7);
    }
    throw new Error("That photo is too large. Try a smaller one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function browserDiagnostics() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Unknown";
  const path = window.location.pathname.replace(/\/(i|t)\/[^/]+/g, "/$1/[trip]");
  return { appVersion: "web", versionCode: null, deviceModel: browser, osVersion: os + " · screen " + path };
}

export default function SupportForm() {
  const [type, setType] = useState<string>("broken");
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState<{ dataUrl: string; name: string } | null>(null);
  const [diagnostics, setDiagnostics] = useState(true);
  const [review, setReview] = useState<{ deviceModel: string; osVersion: string } | null>(null);
  useEffect(() => { setReview(browserDiagnostics()); }, []);
  const [state, setState] = useState<"idle" | "review" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  // One id per message, kept across retries, so a retry never sends it twice.
  const clientMessageId = useRef<string | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    if (!file) return;
    try {
      setPhoto({ dataUrl: await toJpegDataUrl(file), name: file.name });
    } catch (e) {
      setPhoto(null);
      setError(e instanceof Error ? e.message : "That photo couldn't be read.");
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!message.trim()) { setError("Write a message first."); return; }
    if (state !== "review") { setState("review"); return; }
    clientMessageId.current ??= crypto.randomUUID();
    setState("sending");
    try {
      const response = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          message: message.trim(),
          photo: photo?.dataUrl ?? null,
          diagnostics: diagnostics ? browserDiagnostics() : null,
          clientMessageId: clientMessageId.current,
          locale: document.documentElement.lang?.startsWith("he") ? "he" : "en",
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (response.ok && data.ok) { setState("sent"); return; }
      setError(data.message || "We couldn't send that. Please try again, or email us.");
      setState("idle");
    } catch {
      setError("You seem to be offline. Your message is still here; try again when you're connected.");
      setState("idle");
    }
  }

  if (state === "sent") {
    return (
      <div className="wg-card border border-[var(--gold-light)] bg-[#FAF8F3] p-8 text-center" data-testid="support-sent">
        <p className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Thank you</p>
        <p className="mt-3 text-sm leading-7 text-stone-600">We have your message and will get back to you.</p>
        <button type="button" onClick={() => { setMessage(""); setPhoto(null); clientMessageId.current = null; setState("idle"); }} className="mt-6 min-h-11 border border-[var(--gold)] px-6 py-3 text-xs font-bold uppercase tracking-[0.14em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white">
          Send another
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="wg-card border border-[var(--gold-light)] bg-[#FAF8F3] p-6 sm:p-8" data-testid="support-form">
      <fieldset disabled={state === "sending"} className="min-w-0 space-y-5">
        <div>
          <span className={caption}>What is this about?</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {TYPES.map((t) => (
              <label key={t.value} className={`flex min-h-11 cursor-pointer items-center gap-3 border px-4 text-sm ${type === t.value ? "border-[var(--navy)] bg-white text-[var(--navy)]" : "border-[var(--gold-light)] text-stone-700"}`}>
                <input type="radio" name="type" value={t.value} checked={type === t.value} onChange={() => setType(t.value)} />
                {t.label}
              </label>
            ))}
          </div>
        </div>
        <label className="block">
          <span className={caption}>Your message *</span>
          <textarea dir="auto" value={message} onChange={(e) => setMessage(e.target.value.slice(0, 2000))} required maxLength={2000} className={`${inputClass} min-h-[140px] resize-y`} />
          <span className="mt-1.5 block text-xs text-stone-500">{message.length} / 2,000</span>
        </label>
        <div>
          <span className={caption}>Photo (optional)</span>
          {photo ? (
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.dataUrl} alt="The photo you attached" className="h-20 w-20 border border-[var(--gold-light)] object-cover" />
              <button type="button" onClick={() => setPhoto(null)} className="min-h-11 text-sm font-semibold text-[var(--navy)] underline">Remove photo</button>
            </div>
          ) : (
            <label className="inline-flex min-h-11 cursor-pointer items-center border border-[var(--gold)] px-5 text-xs font-bold uppercase tracking-[0.14em] text-[var(--navy)] hover:bg-white">
              Attach a photo
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          )}
        </div>
        <label className="flex items-start gap-3 text-sm text-stone-700">
          <input type="checkbox" checked={diagnostics} onChange={(e) => setDiagnostics(e.target.checked)} className="mt-1" />
          <span>Include my browser, system name and current screen, to help us fix problems. Trip codes, private links and booking references are left out.</span>
        </label>
        {diagnostics && review && <p className="text-sm text-stone-600">Included with this report: {review.deviceModel}, {review.osVersion}.</p>}
        {error ? <p role="alert" className="border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
        {state === "review" && <section className="border border-[var(--gold-light)] bg-white p-4 text-sm text-stone-700" data-testid="support-review">
          <h2 className="font-semibold text-[var(--navy)]">Review before sending</h2>
          <p className="mt-2"><span className="font-semibold">About:</span> {TYPES.find((item) => item.value === type)?.label ?? type}</p>
          <p className="mt-1 whitespace-pre-wrap"><span className="font-semibold">Message:</span> {message.trim()}</p>
          <p className="mt-1"><span className="font-semibold">Photo:</span> {photo ? photo.name : "None"}</p>
          <p className="mt-1"><span className="font-semibold">Diagnostics:</span> {diagnostics && review ? `${review.deviceModel}, ${review.osVersion}` : "Not included"}</p>
        </section>}
        <button type="submit" className="min-h-12 w-full bg-[var(--navy)] px-6 py-3 text-xs font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[var(--navy-dark,#16213f)] disabled:opacity-60 sm:w-auto">
          {state === "sending" ? "Sending…" : state === "review" ? "Send to support" : "Review report"}
        </button>
        {state === "review" && <button type="button" onClick={() => setState("idle")} className="ms-3 min-h-12 px-4 text-sm font-semibold underline">Edit report</button>}
      </fieldset>
    </form>
  );
}
