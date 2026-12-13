"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { coordinatesToPoint } from "@/data/route-utils";
import type { MapMarker } from "@/lib/map-markers";
const AreaMap = dynamic(() => import("@/components/AreaMap"), { ssr: false, loading: () => <p className="p-3 text-sm">Loading map…</p> });
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";
import type { CompanionDay, CompanionItem, CompanionWalletGroup, CompanionWalletRow } from "@/data/companion-demo";
import PersonalPackingChecklist from "./PersonalPackingChecklist";
import { forgetOfflineData } from "@/lib/offline-forget";
import { forgetSignedIn } from "@/lib/use-signed-in";
import { TripCallButton } from "./TripCallButton";

export type FamilyScreen = "home" | "day" | "activity" | "chat" | "messages" | "alerts" | "wallet" | "profile" | "pay";

type ShellLang = "en" | "es" | "he";
type Tab = "home" | "messages" | "wallet" | "profile";
/** App 2.0.5 tab names (native-app tab.trip/messages/wallet/you) and the trip-page chrome. */
export const SHELL_COPY: Record<ShellLang, { tabs: Record<Tab, string>; home: string; chat: string; changes: string; back: string; trips: string; allTrips: string; notifications: string; unreadChanges: string; unreadMessages: string; sample: string; offline: string; nav: string }> = {
  en: { tabs: { home: "Trip", messages: "Messages", wallet: "Wallet", profile: "You" }, home: "Family Trip", chat: "Family chat", changes: "Changes", back: "Back", trips: "Trips", allTrips: "All trips", notifications: "Notifications", unreadChanges: "Notifications (unread trip changes)", unreadMessages: "Messages (unread messages)", sample: "Sample trip · Nothing is booked", offline: "Offline · Showing your last saved trip", nav: "Trip navigation" },
  es: { tabs: { home: "Viaje", messages: "Mensajes", wallet: "Billetera", profile: "Perfil" }, home: "Viaje familiar", chat: "Chat familiar", changes: "Cambios", back: "Atrás", trips: "Viajes", allTrips: "Todos los viajes", notifications: "Notificaciones", unreadChanges: "Notificaciones (cambios del viaje sin leer)", unreadMessages: "Mensajes (mensajes sin leer)", sample: "Viaje de ejemplo · No hay nada reservado", offline: "Sin conexión · Se muestra su último viaje guardado", nav: "Navegación del viaje" },
  he: { tabs: { home: "הטיול", messages: "הודעות", wallet: "ארנק", profile: "הפרופיל שלי" }, home: "טיול משפחתי", chat: "צ׳אט משפחתי", changes: "שינויים", back: "חזרה", trips: "טיולים", allTrips: "כל הטיולים", notifications: "התראות", unreadChanges: "התראות (שינויים בטיול שלא נקראו)", unreadMessages: "הודעות (הודעות שלא נקראו)", sample: "טיול לדוגמה · שום דבר לא הוזמן", offline: "אין חיבור · מוצג הטיול האחרון שנשמר", nav: "ניווט בטיול" },
};

const destinations: { screen: Tab; icon: IconName }[] = [
  { screen: "home", icon: "map-pin" },
  { screen: "messages", icon: "chat" },
  { screen: "wallet", icon: "wallet" },
  { screen: "profile", icon: "account" },
];

/** Initials for the header person chip, e.g. "Dana Levi" -> "DL". */
export function personInitials(name?: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] ?? "" : "")).toUpperCase();
}

export function FamilyTripShell({ screen, title, tripTitle, preview, offline, unread, updates, go, back, scrollRef, children, notice, hideTabs, callCode, callLang, personName }: {
  callCode?: string; callLang?: "en" | "he" | "es"; personName?: string;
  screen: FamilyScreen; title: string; tripTitle: string; preview: boolean; offline: boolean; unread: boolean; updates: boolean;
  go: (screen: FamilyScreen) => void; back: () => void; scrollRef?: RefObject<HTMLDivElement | null>; children: ReactNode; notice?: ReactNode; hideTabs?: boolean;
}) {
  const nested = ["day", "activity", "pay", "alerts"].includes(screen);
  const active = ["day", "activity", "alerts"].includes(screen) ? "home" : screen === "chat" ? "messages" : screen;
  const lang: ShellLang = callLang === "es" || callLang === "he" ? callLang : "en";
  const t = SHELL_COPY[lang];
  const person = personName?.trim();
  const initials = personInitials(person);
  return <div dir={lang === "he" ? "rtl" : "ltr"} lang={lang} className="wg-family-shell flex h-dvh min-h-0 flex-col overflow-hidden bg-[#F7F4EE] font-sans text-[#292524]">
    <header className="shrink-0 border-b border-[#E2D9CC] bg-[#F7F4EE] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-16 w-full max-w-3xl items-center gap-2 px-3">
        {nested ? <button type="button" onClick={back} aria-label={t.back} className="flex min-h-12 shrink-0 items-center gap-1 rounded-xl px-2 text-sm font-semibold hover:bg-slate-100"><span aria-hidden="true" className="text-2xl leading-none rtl:-scale-x-100">‹</span> {t.back}</button> : <Link href="/app?enter=1" prefetch={false} aria-label={t.allTrips} className="flex min-h-12 shrink-0 items-center gap-1 rounded-xl px-2 text-sm font-semibold hover:bg-slate-100"><span aria-hidden="true" className="text-2xl leading-none rtl:-scale-x-100">‹</span> {t.trips}</Link>}
        <div className="min-w-0 flex-1 text-center">
          <h1 className="truncate font-serif text-xl font-normal leading-tight">{screen === "home" ? t.home : screen === "wallet" ? t.tabs.wallet : screen === "messages" ? t.chat : screen === "profile" ? t.tabs.profile : screen === "alerts" ? t.changes : title}</h1>
          {screen !== "home" && screen !== "profile" && <p dir="auto" className="block truncate text-xs text-slate-600">{tripTitle}</p>}
        </div>
        {person && <button type="button" onClick={() => go("profile")} data-testid="header-person" aria-label={t.tabs.profile + ": " + person} className="flex min-h-12 max-w-[11rem] shrink-0 items-center gap-2 rounded-xl px-1.5 hover:bg-[#EFE8DA]">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[#15204A] text-xs font-bold text-white">{initials}</span>
          <span dir="auto" className="hidden truncate text-sm font-semibold sm:block">{person}</span>
        </button>}
        <button type="button" onClick={() => go("alerts")}
          aria-label={updates ? t.unreadChanges : t.notifications}
          aria-current={screen === "alerts" ? "page" : undefined}
          title={t.notifications}
          className="relative grid size-12 shrink-0 place-items-center rounded-xl border border-[#E2D9CC] bg-[#FFFDFC] hover:bg-[#EFE8DA]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.7 21a2 2 0 0 1-3.4 0" />
          </svg>
          {updates && <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-2.5 rounded-full border-2 border-[#FFFDFC] bg-[#A3782F]" />}
        </button>
      </div>
      {preview && <p className="border-t border-slate-100 bg-[#f9f4e8] px-4 py-1.5 text-center text-xs font-medium text-[#6B4A1C]">{t.sample}</p>}
      {!preview && notice}
      {offline && <p role="status" className="bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900">{t.offline}</p>}
      {screen === "messages" && callCode && <TripCallButton code={callCode} lang={callLang} />}
    </header>
    <div ref={scrollRef} className={screen === "messages" ? "wg-scroll flex min-h-0 flex-1 flex-col overflow-hidden" : "wg-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain"}>
      <div className={screen === "messages" ? "mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col" : "mx-auto w-full max-w-3xl"}>{children}</div>
    </div>
    {!hideTabs && <nav aria-label={t.nav} className="shrink-0 border-t border-[#E2D9CC] bg-[#FFFDFC] pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto grid max-w-3xl grid-cols-4 gap-1 p-2">
      {destinations.map(({screen: destination, icon}) => {
        const name = t.tabs[destination];
        const selected = active === destination;
        const badge = destination === "messages" && unread;
        return <button key={destination} type="button" onClick={() => go(destination)} aria-current={selected ? "page" : undefined} aria-label={badge ? t.unreadMessages : undefined} className={`relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-xs ${selected ? "bg-[#C6A15B] font-bold text-[#292524]" : "font-medium text-stone-700 hover:bg-[#F7F4EE]"}`}>
          <span className="relative grid h-6 w-10 place-items-center"><Icon name={icon} className="size-[22px]" strokeWidth={selected ? 2.2 : 1.8} />{badge && <span className="absolute right-2 top-0 size-2.5 rounded-full border-2 border-white bg-[#b13f38]" />}</span>{name}
        </button>;
      })}
      </div>
    </nav>}
  </div>;
}

const eventIcon = (item: CompanionItem): IconName => item.event?.kind === "flight" ? "plane" : item.event?.kind === "lodging" ? "bed" : item.kind === "travel" ? "route" : item.kind === "meal" ? "map-pin" : item.kind === "sight" ? "map-pin" : "list";

export function FamilySchedule({ title, dates, days, selected, today, isToday, items, next, current, timeZone, finished, preview, select, open, actions, extras, walletGroups, onWallet, openDocument }: {
  title: string; dates: string; days: CompanionDay[]; selected: number; today: number; isToday: boolean; items: CompanionItem[];
  next: number | null; current: number | null; timeZone?: string; finished?: boolean; preview: boolean;
  select: (day: number) => void; open: (day: number, item: number) => void; actions: (item: CompanionItem) => ReactNode; extras?: ReactNode; walletGroups: CompanionWalletGroup[]; onWallet: () => void; openDocument: (file: NonNullable<CompanionWalletRow["attachments"]>[number]) => ReactNode;
}) {
  const day = days[selected] ?? days[0];
  const [showEarlier, setShowEarlier] = useState(false);
  const [query, setQuery] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = (values: (string | undefined)[]) => terms.every(term => values.join(" ").toLocaleLowerCase().includes(term));
  const results = terms.length ? days.flatMap((d, di) => d.items.flatMap((item, i) => matches([item.title, item.place, item.time, d.name, d.date]) ? [{ item, di, i, day: d.name }] : [])) : [];
  const files = terms.length ? walletGroups.flatMap(g => g.rows.flatMap(r => (r.attachments ?? []).filter(a => matches([r.title, r.address, a.name])).map(a => ({ file: a, title: r.title })))) : [];
  const upcoming = isToday ? items[current ?? next ?? -1] : undefined;
  const markers: MapMarker[] = items.flatMap((item,i) => {
    const point = coordinatesToPoint(item.coordinates);
    return point && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180 ? [{id:String(i), name:item.title, kind:item.event?.kind === "lodging" ? "stay" : "attraction", ...point}] : [];
  });
  const visibleFrom = isToday ? Math.max(0, current ?? next ?? 0) : 0;
  const dayStrip = useRef<HTMLDivElement>(null);
  useEffect(() => { const selectedDay = dayStrip.current?.children[selected] as HTMLElement | undefined; if (selectedDay && dayStrip.current) dayStrip.current.scrollLeft = Math.max(0, selectedDay.offsetLeft - 8); }, [selected]);
  return <div className="space-y-4 px-4 pb-6 pt-4">
    <section className="rounded-2xl bg-[#15204A] p-4 text-white">
      <div className="flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/10"><Icon name="suitcase" className="size-6 text-[#e8c985]" /></div>
        <div className="min-w-0"><h2 className="font-serif text-2xl font-normal leading-snug [overflow-wrap:anywhere]">{title}</h2><p className="mt-1 text-sm text-white/85">{dates}{finished ? " · Trip finished" : ""}</p></div>
      </div>
    </section>
    {!terms.length && upcoming && <section className="rounded-xl border border-[#C6A15B] bg-white p-4"><p className="text-sm font-bold text-[#6B4A1C]">{current !== null ? "Happening now" : "Next up"}</p><button type="button" onClick={() => open(selected,current ?? next!)} className="mt-2 block min-h-11 w-full text-left"><strong className="block text-lg">{upcoming.title}</strong><span className="text-sm text-slate-600">{upcoming.time}{upcoming.timeZone ? " · " + upcoming.timeZone.replaceAll("_", " ") : ""} · {upcoming.place}</span></button>{actions(upcoming)}</section>}
    <section className="rounded-xl border border-slate-200 bg-white p-3">
      <label className="block text-sm font-bold" htmlFor="family-trip-search">Find anything in this trip</label>
      <div className="mt-2 flex gap-2"><input id="family-trip-search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Hotel, flight, activity or ticket" className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-base" /></div>
      {terms.length > 0 && <div className="mt-3 space-y-2" aria-live="polite">
        <p className="text-sm text-slate-600">{results.length + files.length} results</p>
        {results.map(({item, di, i, day}) => <button key={di + ":" + i} type="button" onClick={() => open(di,i)} className="block min-h-11 w-full rounded-lg bg-slate-50 p-3 text-left"><strong className="block text-sm">{item.title}</strong><span className="text-xs text-slate-600">{day} · {item.time} · {item.place}</span></button>)}
        <button type="button" onClick={onWallet} className="min-h-11 text-sm font-semibold underline">Find personal uploads in Wallet</button>
        {files.map(({file,title}) => <div key={file.id + title} className="rounded-lg bg-slate-50 p-3 text-left"><p className="text-xs text-slate-600">{title} · Wallet</p>{openDocument(file)}</div>)}
      </div>}
    </section>

    <section aria-label="Choose a day">
      <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-base font-bold">Schedule</h2><label className="ml-auto"><span className="sr-only">All days</span><select aria-label="All days" value={selected} onChange={e => select(Number(e.target.value))} className="min-h-11 max-w-[110px] rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold"><option value={selected}>All days</option>{days.map((d,i) => i !== selected ? <option key={i} value={i}>{d.name}</option> : null)}</select></label><button type="button" onClick={() => select(today)} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[#15204A] hover:bg-slate-200">{preview || finished || !days[today]?.today ? "First day" : "Today"}</button></div>
      <div ref={dayStrip} className="relative flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
        {days.map((d, i) => <button key={d.date ?? i} type="button" aria-label={d.name} aria-pressed={i === selected} onClick={() => select(i)} className={`flex min-h-[68px] min-w-[60px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border px-2 ${i === selected ? "border-[#15204A] bg-[#15204A] text-white" : "border-slate-200 bg-white text-[#15204A]"}`}><span className="text-xs font-medium">{d.dow}</span><span className="text-xl font-bold leading-none">{d.dom}</span>{i === today && !preview && !finished && <span className="size-1.5 rounded-full bg-[#C6A15B]" />}</button>)}
      </div>
    </section>
    <section aria-label="Daily itinerary">
      <div className="mb-3 flex items-center justify-between gap-2"><div><h2 className="text-lg font-bold">{isToday ? "Today · " : ""}{day.name}</h2><p className="mt-1 text-sm text-slate-600">Day {selected + 1} of {days.length}{items.some(item => item.timeZone && item.timeZone !== timeZone) ? " · Local times shown by event" : timeZone ? " · " + timeZone.replaceAll("_", " ") : ""}</p></div><div className="flex shrink-0 gap-1"><button type="button" aria-label="Previous day" disabled={selected===0} onClick={()=>select(selected-1)} className="grid size-11 place-items-center rounded-xl border border-slate-200 bg-white text-xl disabled:opacity-40">‹</button><button type="button" aria-label="Next day" disabled={selected===days.length-1} onClick={()=>select(selected+1)} className="grid size-11 place-items-center rounded-xl border border-slate-200 bg-white text-xl disabled:opacity-40">›</button></div></div>
      <button type="button" aria-expanded={mapOpen} onClick={() => setMapOpen(v => !v)} className="mb-3 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-left text-sm font-semibold"> {mapOpen ? "Hide daily locations" : "Daily map and directions"}</button>
      {mapOpen && <div className="mb-3 space-y-2 rounded-xl border border-slate-200 bg-white p-3">{markers.length > 0 && <AreaMap key={selected} center={null} centerName={null} markers={markers} height={280} loadKosher={false} tripOnly />}{items.filter(item => item.place && item.kind !== "travel").map((item,i) => <div key={i} className="border-b border-slate-100 pb-2 last:border-0"><p className="font-semibold">{item.title}</p><p className="text-sm text-slate-600">{item.place}</p>{actions(item)}</div>)}{!items.some(item => item.place && item.kind !== "travel") && <p className="text-sm text-slate-600">No locations listed for this day.</p>}</div>}
      {day.guideNote && <p className="mb-3 rounded-xl border border-slate-200 bg-white p-3 text-sm leading-relaxed">{day.guideNote}</p>}
      {day.shabbosNote && <p className="mb-3 rounded-xl border border-slate-200 bg-white p-3 text-sm leading-relaxed">{day.shabbosNote}</p>}
      <div className="space-y-2">
        {visibleFrom > 0 && <button type="button" aria-expanded={showEarlier} onClick={() => setShowEarlier(value => !value)} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-left text-sm font-semibold">{showEarlier ? "Hide earlier events" : "Earlier today · " + visibleFrom}<span className="float-right" aria-hidden="true">{showEarlier ? "−" : "+"}</span></button>}
        {items.map((item, i) => {
          if (!showEarlier && i < visibleFrom) return null;
          const status = isToday && i === current ? "Happening now" : isToday && i === next ? "Next up" : "";
          const links = actions(item);
          return <article key={item.event?.id ?? i} className={`overflow-hidden rounded-xl border bg-white ${status ? "border-[#C6A15B]" : "border-slate-200"}`}>
            <button type="button" onClick={() => open(selected, i)} className="flex min-h-[86px] w-full items-start gap-3 p-3.5 text-left hover:bg-slate-50">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#edf0f7]"><Icon name={eventIcon(item)} className="size-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-slate-600">{item.time || "Anytime"}{item.time && item.timeZone && <span className="text-xs font-normal">{item.timeZone.replaceAll("_"," ")}</span>}{status && <span className="rounded-full bg-[#f6eddb] px-2 py-0.5 text-[#6B4A1C]">{status}</span>}</span>
                <span className="mt-1 block text-[15px] font-bold leading-snug">{item.title}</span>{item.place && <span className="mt-1 block text-sm leading-snug text-slate-600">{item.place}</span>}
              </span><span aria-hidden="true" className="self-center text-xl text-slate-500">›</span>
            </button>
            {links && <div className="border-t border-slate-100 px-4 py-1.5">{links}</div>}
          </article>;
        })}
        {!items.length && <p className="rounded-xl bg-white p-5 text-sm text-slate-600">Nothing scheduled for this day.</p>}
      </div>
    </section>
    {extras}
  </div>;
}

export function AppSignOut() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signOut() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/account/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      forgetSignedIn();
      await forgetOfflineData();
      document.cookie = "wg-app-path=; path=/; max-age=0; SameSite=Lax";
      window.location.replace("/app?enter=1");
    } catch { setError("Could not sign out. Check your connection and try again."); setBusy(false); }
  }
  return <><button type="button" onClick={() => void signOut()} disabled={busy} className="flex min-h-12 w-full items-center justify-center rounded-xl border border-red-200 bg-white px-4 font-semibold text-red-800 disabled:opacity-50">{busy ? "Signing out…" : "Sign out"}</button>{error && <p role="alert" className="text-sm text-red-800">{error}</p>}</>;
}

export function FamilyAccount({ name, preview, signedIn, onWallet, onUpdates, onAssistant, calendarHref, packingScope, personalCode }: {
  name?: string; preview: boolean; signedIn: boolean; onWallet: () => void; onUpdates: () => void; onAssistant?: () => void; calendarHref?: string; packingScope?: string; personalCode?: string;
}) {
  const row = "flex min-h-14 w-full items-center justify-between gap-4 px-4 text-left text-sm font-semibold";
  return <div className="space-y-5 p-4">
    <section className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4"><span className="grid size-12 shrink-0 place-items-center rounded-full bg-[#e9edf7]"><Icon name="account" className="size-6" /></span><div><h2 className="font-bold">{preview ? "Sample traveler" : name || "Your account"}</h2><p className="text-sm text-slate-600">{preview ? "Explore the companion" : signedIn ? "Signed in" : "Viewing a shared trip"}</p></div></section>
    {personalCode && <section className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="font-bold">Your personal trip code</h2><p className="mt-1 text-sm text-slate-600">Use your own email on every device. Your chat identity and access stay the same. Do not share your personal code.</p><input aria-label="Your personal trip code" value={personalCode} readOnly onFocus={e=>e.target.select()} className="mt-3 min-h-11 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"/></section>}
    <div><h2 className="mb-2 text-sm font-bold text-slate-600">Trip settings</h2><div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <Link href="/app?enter=1" className={row}>All trips <span aria-hidden="true">›</span></Link>
      <button onClick={onUpdates} className={row}>Notifications and updates <span aria-hidden="true">›</span></button>
      <button onClick={onWallet} className={row}>Offline tickets <span aria-hidden="true">›</span></button>
      {calendarHref && <a href={calendarHref} download className={row}>Download trip calendar <span aria-hidden="true">›</span></a>}
      {onAssistant && <button onClick={onAssistant} className={row}>Travel assistant <span aria-hidden="true">›</span></button>}
    </div></div>
    {(packingScope || preview) && <PersonalPackingChecklist key={packingScope ?? "sample"} scope={packingScope ?? "sample"} preview={preview} />}
    <div><h2 className="mb-2 text-sm font-bold text-slate-600">Help and about</h2><div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <Link href="/contact?app=1" className={row}>Contact support <span aria-hidden="true">›</span></Link>
      <Link href="/contact?app=1&amp;reason=app-feedback" className={row}>Suggest an improvement <span aria-hidden="true">›</span></Link>
      <Link href="/privacy?app=1" className={row}>Privacy policy <span aria-hidden="true">›</span></Link>
      <Link href="/terms?app=1" className={row}>Terms of use <span aria-hidden="true">›</span></Link>
      {signedIn && <Link href="/app/settings" className={row}>Manage account <span aria-hidden="true">›</span></Link>}
    </div></div>
    {signedIn ? <AppSignOut /> : <Link href="/login?next=%2Fapp%3Fenter%3D1" className="flex min-h-12 items-center justify-center rounded-xl bg-[#15204A] font-semibold text-white">Sign in</Link>}
    <p className="text-xs leading-relaxed text-slate-600">Saved tickets are cleared when you sign out. Exported files remain on your device.</p>
  </div>;
}
