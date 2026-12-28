"use client";

import { useState } from "react";

const COPY = {
  en: { title: "Share a friend's scheduled flight", flight: "Flight", from: "From", to: "To", depart: "Scheduled departure", arrive: "Scheduled arrival", make: "Create share link", copied: "Link ready. It shows scheduled times only, not live status.", note: "The link has no booking reference." },
  es: { title: "Compartir el vuelo programado de un amigo", flight: "Vuelo", from: "Desde", to: "Hasta", depart: "Salida programada", arrive: "Llegada programada", make: "Crear enlace", copied: "Enlace listo. Muestra solo horarios programados, no el estado en vivo.", note: "El enlace no incluye una referencia de reserva." },
  he: { title: "שיתוף טיסה מתוכננת של חבר", flight: "טיסה", from: "מ", to: "אל", depart: "המראה מתוכננת", arrive: "נחיתה מתוכננת", make: "יצירת קישור", copied: "הקישור מוכן. הוא מציג זמנים מתוכננים בלבד, לא סטטוס חי.", note: "הקישור לא כולל אסמכתת הזמנה." },
} as const;

export default function FollowFriendFlight({ lang }: { lang: "en" | "es" | "he" }) {
  const copy = COPY[lang] ?? COPY.en;
  const [flight, setFlight] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [depart, setDepart] = useState("");
  const [arrive, setArrive] = useState("");
  const [link, setLink] = useState("");
  return (
    <form
      className="mt-6 space-y-3 rounded-xl border border-[var(--gold-light)] bg-white p-4"
      data-testid="follow-friend-flight"
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams({ friend: "1" });
        if (flight.trim()) params.set("flight", flight.trim());
        if (from.trim()) params.set("from", from.trim());
        if (to.trim()) params.set("to", to.trim());
        if (depart.trim()) params.set("depart", depart.trim());
        if (arrive.trim()) params.set("arrive", arrive.trim());
        if (lang !== "en") params.set("lang", lang);
        setLink(`${window.location.origin}/follow-flight?${params.toString()}`);
      }}
    >
      <p className="font-semibold">{copy.title}</p>
      <p className="text-xs text-stone-600">{copy.note}</p>
      <label className="block text-sm">{copy.flight}<input className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 px-3" value={flight} onChange={(e) => setFlight(e.target.value)} /></label>
      <label className="block text-sm">{copy.from}<input className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 px-3" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label className="block text-sm">{copy.to}<input className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 px-3" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <label className="block text-sm">{copy.depart}<input className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 px-3" value={depart} onChange={(e) => setDepart(e.target.value)} placeholder="2027-06-13 18:30" /></label>
      <label className="block text-sm">{copy.arrive}<input className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 px-3" value={arrive} onChange={(e) => setArrive(e.target.value)} placeholder="2027-06-14 08:45" /></label>
      <button type="submit" className="min-h-11 rounded-lg bg-[#15204A] px-4 text-sm font-semibold text-white">{copy.make}</button>
      {link && <p className="break-all text-sm"><a className="font-semibold underline" href={link}>{link}</a></p>}
      {link && <p className="text-xs text-stone-600">{copy.copied}</p>}
    </form>
  );
}
