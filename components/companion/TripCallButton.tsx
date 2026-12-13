"use client";

import { useState } from "react";
import { Icon } from "@/components/icons/Icon";

type Lang = "en" | "he" | "es";
// offline / checkFailed / notYet / signin are the app 2.0.5 strings (native-app src/i18n/call-copy.ts), word for word.
const COPY: Record<Lang, { call: string; notYet: string; busy: string; app: string; failed: string; working: string; offline: string; checkFailed: string; signin: string }> = {
  en: { call: "Voice call", notYet: "Calls aren't available yet. You can still send a message.", busy: "This call is no longer available.", app: "You're on the call list. Open the White Glove Itineraries app to talk; calling from the browser comes next.", failed: "Couldn't reach the call service. Try again, or send a message.", working: "Connecting…", offline: "You’re offline. Calls need an internet connection; try again when you’re back online.", checkFailed: "Couldn’t check whether calls are on. Try again in a moment.", signin: "Sign in to call your trip group." },
  es: { call: "Llamada de voz", notYet: "Las llamadas todavía no están disponibles. Puede enviar un mensaje.", busy: "Esta llamada ya no está disponible.", app: "Está en la llamada. Abra la app White Glove Itineraries para hablar; las llamadas desde el navegador llegarán después.", failed: "No se pudo conectar con el servicio de llamadas. Inténtelo de nuevo o envíe un mensaje.", working: "Conectando…", offline: "No tiene conexión. Las llamadas necesitan internet; inténtelo de nuevo cuando vuelva a estar en línea.", checkFailed: "No se pudo comprobar si las llamadas están activas. Inténtelo de nuevo en un momento.", signin: "Inicie sesión para llamar a su grupo del viaje." },
  he: { call: "שיחה קולית", notYet: "שיחות עדיין לא זמינות. אפשר עדיין לשלוח הודעה.", busy: "השיחה כבר לא זמינה.", app: "נרשמת לשיחה. כדי לדבר, פתחו את האפליקציה White Glove Itineraries; שיחות מהדפדפן יגיעו בהמשך.", failed: "לא ניתן להתחבר לשירות השיחות. נסו שוב או שלחו הודעה.", working: "מתחברים…", offline: "אין חיבור לאינטרנט. שיחות דורשות חיבור; נסו שוב כשהחיבור יחזור.", checkFailed: "לא ניתן לבדוק כרגע אם השיחות פעילות. נסו שוב בעוד רגע.", signin: "יש להתחבר כדי להתקשר לקבוצת הטיול." },
};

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
  return <div dir={lang === "he" ? "rtl" : "ltr"} className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
    <button type="button" data-testid="web-call-start" onClick={() => void start()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 px-4 text-sm font-bold text-[#15204A] disabled:opacity-60">
      <Icon name="phone" className="size-[18px]" /> {c.call}
    </button>
    {note && <p role="status" className="min-w-40 flex-1 text-[13px] text-slate-600">{note}</p>}
  </div>;
}
