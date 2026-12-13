"use client";

import { useState } from "react";
import { Icon } from "@/components/icons/Icon";

import { CALL_COPY as COPY, type CallLang as Lang } from "@/lib/trip-page-copy";

/** App 2.0.5 parity (NAT-021): which note a call answer gets. null = the request never reached the server (offline). */
export function callNoteFor(status: number | null): "offline" | "notYet" | "busy" | "app" | "checkFailed" | "signin" | "failed" {
  if (status === null) return "offline";
  if (status === 503 || status === 404) return "notYet";
  if (status === 409) return "busy";
  if (status >= 200 && status < 300) return "app";
  if (status === 401 || status === 403) return "signin";
  if (status >= 500) return "checkFailed";
  return "failed";
}

/**
 * App 2.0.4 parity: the same "Voice call" button the app shows in Messages, on the trip page's chat.
 * It talks to POST /api/trip-group/calls (signed-in trip members only). With no LiveKit keys the server answers
 * 503 calls_unavailable and this says so plainly. Browser audio is not in this preview: after a successful start
 * it says, truthfully, that talking needs the app (no false "Connected").
 */
export function TripCallButton({ code, lang = "en" }: { code: string; lang?: Lang }) {
  const c = COPY[lang] ?? COPY.en;
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true); setNote(c.working);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setNote(c.offline); setBusy(false); return; }
    try {
      const res = await fetch("/api/trip-group/calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, action: "start" }) });
      setNote(c[callNoteFor(res.status)]);
    } catch { setNote(c[callNoteFor(null)]); } finally { setBusy(false); }
  }
  return <div dir={lang === "he" ? "rtl" : "ltr"} lang={lang} className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
    <button type="button" data-testid="web-call-start" onClick={() => void start()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 px-4 text-sm font-bold text-[#15204A] disabled:opacity-60">
      <Icon name="phone" className="size-[18px]" /> {c.call}
    </button>
    {note && <p role="status" className="min-w-40 flex-1 text-[13px] text-slate-600">{note}</p>}
  </div>;
}
