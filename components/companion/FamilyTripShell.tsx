"use client";
import AddToGoogleWallet from "@/components/companion/AddToGoogleWallet";
const HEBREW_TRIP_WORDS = {
  hebrew: { tomorrow: "מחר", inDays: "בעוד", days: "ימים", day: "יום", of: "מתוך", leaveBy: "לצאת עד", photo: "צילום:", addIcs: "הוספה ליומן (.ics)", gcalItem: "יומן Google", gcalTrip: "הוספה ליומן Google", language: "שפה" },
};
import MyLocationButton from "./MyLocationButton";


import Link from "next/link";
import { coordinatesToPoint } from "@/data/route-utils";
import type { MapMarker } from "@/lib/map-markers";
import DayMapPins from "@/components/companion/DayMapPins";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon, type IconName } from "@/components/icons/Icon";
import type { CompanionDay, CompanionItem, CompanionWalletGroup, CompanionWalletRow } from "@/data/companion-demo";
import PersonalPackingChecklist from "./PersonalPackingChecklist";
import QuickAddSheet, { QuickAddButton, QuickAddDayItems, useQuickAddItems } from "./QuickAdd";
import { QUICK_ADD_COPY } from "@/lib/quick-add/copy";
import { TRIP_COPY } from "@/lib/trip-page-copy";
import { coordinatesToPoint as quickAddPoint } from "@/data/route-utils";
import { forgetOfflineData } from "@/lib/offline-forget";
import { forgetSignedIn } from "@/lib/use-signed-in";
import { TripCallButton } from "./TripCallButton";
import { TripLangContext, useTripCopy, useTripLang } from "./trip-lang";
import { fill, localDay } from "@/lib/trip-page-copy";
import { formatClock, formatTripRange, isolateLatin, localizeNote, localizeTitle, zoneName } from "@/lib/trip-wallet-copy";
import { localizeTravelLeg } from "@/lib/travel-method";
import { localizeFlightLabel } from "@/lib/schedule-times";
import { ImportBookingBox, LayoverPill, ShareTripButton, dayLooksEmpty, parityCopy, useHiddenDays, wallClockOf } from "./TripParityBits";
import { destinationPhotoFor } from "@/lib/destination-photos";

/** globals.css sets text-wrap: balance on h1 and pretty on p outside any layer, which beats Tailwind's truncate; inline wins, so the name stays on one line with an ellipsis. */
/** G22: leave for the airport 3 hours before a departing flight, the same lead time as the reminder emails. */
function leaveByClock(time: string | undefined, travelMinutes = 0, leadMinutes = 180): string | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(time ?? "");
  if (!m) return null;
  const mins = (Number(m[1]) * 60 + Number(m[2]) - leadMinutes - travelMinutes + 1440) % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}
/** G26: trip countdown from the first and last day, by the viewer's own date. */
function tripCountdown(days: { date?: string }[], lang: string, countdownToday: string): string | null {
  const dated = days.map((d) => d.date).filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d))).sort();
  if (!dated.length) return null;
  if (!countdownToday) return null;
  const today = countdownToday;
  const dayNum = (d: string) => Math.round(Date.parse(d + "T00:00:00Z") / 86400000);
  const start = dayNum(dated[0]);
  const end = dayNum(dated[dated.length - 1]);
  const now = dayNum(today);
  const hw = HEBREW_TRIP_WORDS.hebrew;
  if (now < start) {
    const n = start - now;
    if (n === 1) return lang === "he" ? hw.tomorrow : lang === "es" ? "Mañana" : "Tomorrow";
    return lang === "he" ? `${hw.inDays} ${n} ${hw.days}` : lang === "es" ? `En ${n} días` : `In ${n} days`;
  }
  if (now <= end) {
    const n = now - start + 1;
    const total = end - start + 1;
    return lang === "he" ? `${hw.day} ${n} ${hw.of} ${total}` : lang === "es" ? `Día ${n} de ${total}` : `Day ${n} of ${total}`;
  }
  return null;
}
function leaveByLabel(lang: string): string {
  return lang === "he" ? HEBREW_TRIP_WORDS.hebrew.leaveBy : lang === "es" ? "Salir antes de" : "Leave by";
}

const NOWRAP = { whiteSpace: "nowrap", textWrap: "nowrap" } as const;

/** Bottom padding for whatever scrolls under the floating tab bar: its height (about 5.25rem) plus the gap under it and the phone's safe area. */
export const TAB_BAR_CLEARANCE = "pb-[calc(6.5rem+env(safe-area-inset-bottom))]";

export type FamilyScreen = "home" | "day" | "activity" | "chat" | "messages" | "alerts" | "wallet" | "profile" | "pay";

import { SHELL_COPY, type ShellLang, type ShellTab as Tab } from "@/lib/trip-page-copy";
import LanguageSwitch from "@/components/LanguageSwitch";
import TravelerProfileCard from "@/components/TravelerProfileCard";
import { bookingGapHref, bookingGapLabel, findBookingGaps } from "@/lib/still-to-book";
import DayForecast from "@/components/companion/DayForecast";
export { SHELL_COPY };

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

export function FamilyTripShell({ screen, tripTitle, dates, preview, offline, unread, updates, go, back, scrollRef, children, notice, hideTabs, hideWallet = false, callCode, callLang, shareId }: {
  callCode?: string; callLang?: "en" | "he" | "es"; shareId?: string;
  screen: FamilyScreen; tripTitle: string; /** Localized date range under the trip name, e.g. "12 – 17 December 2026". */ dates?: string; preview: boolean; offline: boolean; unread: boolean; updates: boolean;
  go: (screen: FamilyScreen) => void; back: () => void; scrollRef?: RefObject<HTMLDivElement | null>; children: ReactNode; notice?: ReactNode; hideTabs?: boolean; /** hideWallet: omit the Wallet tab for a guest the owner hid the wallet from. */ hideWallet?: boolean;
}) {
  const [largeText, setLargeText] = useState(false);
  useEffect(() => {
    const check = () => setLargeText(parseFloat(getComputedStyle(document.documentElement).fontSize) >= 19.5);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  const nested = ["day", "activity", "pay", "alerts"].includes(screen);
  const active = ["day", "activity", "alerts"].includes(screen) ? "home" : screen === "chat" ? "messages" : screen;
  const lang: ShellLang = callLang === "es" || callLang === "he" ? callLang : "en";
  useEffect(() => {
    const root = document.documentElement;
    const prevLang = root.lang;
    const prevDir = root.dir;
    root.lang = lang;
    root.dir = lang === "he" ? "rtl" : "ltr";
    return () => { root.lang = prevLang; root.dir = prevDir; };
  }, [lang]);
  const t = SHELL_COPY[lang];
  const name = isolateLatin(tripTitle?.trim() || t.brand, lang);
  const range = tripTitle?.trim() ? dates?.trim() : "";
  const heroPhoto = destinationPhotoFor(tripTitle);
  const compactHeader = screen === "messages";
  const glassButton = "relative grid h-[44px] w-[44px] !min-h-[44px] !min-w-[44px] aspect-square shrink-0 self-start place-items-center rounded-full border border-white/30 bg-white/18 p-0 leading-none text-[#FBF6EE] backdrop-blur-sm transition hover:bg-white/28 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FBF6EE]";
  const glassStyle = { width: 44, height: 44, minWidth: 44, minHeight: 44 } as const;
  const photoCreditPrefix = lang === "he" ? HEBREW_TRIP_WORDS.hebrew.photo : lang === "es" ? "Foto:" : "Photo:";
  return <div dir={lang === "he" ? "rtl" : "ltr"} lang={lang} className="wg-family-shell relative flex h-dvh min-h-0 flex-col overflow-hidden bg-[#F6F0E6] font-sans text-[#2E211A]">
    <header className="relative shrink-0 overflow-hidden bg-[#2E211A] pt-[env(safe-area-inset-top)] text-[#FBF6EE]" data-testid="trip-photo-header">
      <div className={`relative w-full overflow-hidden ${compactHeader ? "min-h-[60px]" : "min-h-[156px]"}`}>
        {heroPhoto ? (
          <img
            src={heroPhoto.src}
            alt=""
            width={heroPhoto.width}
            height={heroPhoto.height}
            loading="lazy"
            decoding="async"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden bg-[#2E211A]">
            <span className="absolute -end-16 -top-24 size-64 rounded-full border border-[#FBF6EE]/12" />
            <span className="absolute -bottom-20 -start-10 size-44 rounded-full bg-[#B5563A]/20" />
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: heroPhoto
              ? "linear-gradient(180deg, rgba(26,17,12,0.44) 0%, rgba(26,17,12,0.68) 55%, rgba(26,17,12,0.88) 100%)"
              : "linear-gradient(180deg, rgba(42,30,23,0.12) 0%, rgba(26,17,12,0.52) 100%)",
          }}
        />
        <div className={`relative z-10 mx-auto flex w-full max-w-3xl flex-col justify-between ${compactHeader ? "min-h-[56px] gap-1 px-4 py-2" : "min-h-[156px] gap-3 px-4 pb-4 pt-3"}`}>
          <div className={compactHeader ? "flex items-center justify-between gap-2" : "flex flex-col gap-2.5"}>
            <div className="flex min-w-0 flex-1 items-center gap-2.5" data-testid="header-trip">
              {nested && (
                <button type="button" onClick={back} aria-label={t.back} className={glassButton} style={glassStyle}>
                  <span aria-hidden="true" className="text-2xl leading-none rtl:-scale-x-100">‹</span>
                </button>
              )}
              <div className="min-w-0 flex-1">
                {!compactHeader && <span className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-[#E8C9B4]">WHITE GLOVE</span>}
                <Link href="/app?enter=1" prefetch={false} className={`block min-w-0 ${compactHeader ? "" : "mt-1.5"}`}>
                  <h1 dir="auto" title={name} data-testid="header-trip-name" className={`text-start font-serif font-[family-name:var(--font-display)] font-medium text-[#FBF6EE] ${compactHeader ? "whitespace-normal break-words text-base leading-snug" : "whitespace-normal break-words text-[26px] leading-[1.2]"}`}>{name}</h1>
                </Link>
                {range && <p dir="auto" data-testid="header-trip-dates" className={compactHeader ? "sr-only" : "mt-1 whitespace-normal break-words text-start text-xs font-medium text-[#E8C9B4]"}>{range}</p>}
              </div>
            </div>
            <div className={compactHeader ? "flex shrink-0 items-center gap-1.5" : "order-first flex w-full shrink-0 items-center justify-end gap-1.5"}>
              {shareId && <ShareTripButton shareId={shareId} locale={lang} variant="glass" />}
              <Link href="/app?enter=1" prefetch={false} id="open-switcher" data-testid="open-switcher" aria-label={t.allTrips} title={t.allTrips} className={glassButton} style={glassStyle}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 8h15" /><path d="m15 4 4 4-4 4" /><path d="M20 16H5" /><path d="m9 12-4 4 4 4" />
                </svg>
              </Link>
              <button type="button" id="open-trip-notifications" data-testid="open-trip-notifications" onClick={() => go("alerts")}
                aria-label={updates ? t.unreadChanges : t.notifications}
                aria-current={screen === "alerts" ? "page" : undefined}
                title={t.notifications}
                className={glassButton} style={glassStyle}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.7 21a2 2 0 0 1-3.4 0" />
                </svg>
                {updates && <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-2.5 rounded-full border-2 border-[#2E211A] bg-[#B5563A]" />}
              </button>
            </div>
          </div>
          {!compactHeader && heroPhoto && (
            <div className="flex justify-end">
              <a
                href={heroPhoto.termsHref}
                data-testid="header-photo-credit"
                className="inline-flex !min-h-0 items-center rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium leading-none text-[#FBF6EE]/95 underline-offset-2 hover:underline"
              >
                {photoCreditPrefix} {heroPhoto.creditLabel}
              </a>
            </div>
          )}
        </div>
      </div>
      {preview && <p className="border-t border-[#E8DCCB] bg-[#F3E2D8] px-4 py-1.5 text-center text-xs font-medium text-[#9A4529]">{t.sample}</p>}
      {!preview && notice}
      {offline && <p role="status" className="bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-900">{t.offline}</p>}
      {screen === "messages" && !preview && callCode && callCode !== "sample" && <TripCallButton code={callCode} lang={callLang} />}
    </header>
    <div ref={scrollRef} className={screen === "messages" ? "wg-scroll flex min-h-0 flex-1 flex-col overflow-hidden" : "wg-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain"}>
      <div className={(screen === "messages" ? "mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col" : "mx-auto w-full max-w-3xl") + (hideTabs ? "" : " " + TAB_BAR_CLEARANCE)}><TripLangContext.Provider value={lang}>{screen === "alerts" && <h2 className="px-4 pt-4 font-serif text-xl font-normal">{t.changes}</h2>}{children}</TripLangContext.Provider></div>
    </div>
    {/* The tab bar floats over the page as a rounded card (app 2.0.7): about 28px corners, 12 to 16px side margins, a soft shadow, and the phone's bottom and side safe areas kept clear. Everything it covers has bottom padding (TAB_BAR_CLEARANCE) so nothing is hidden behind it. */}
    {!hideTabs && <nav aria-label={t.nav} data-testid="trip-tab-bar" data-large-text={largeText ? "true" : undefined} className="pointer-events-none absolute inset-x-0 bottom-0 z-20 pb-[max(0.75rem,calc(env(safe-area-inset-bottom)+0.25rem))] ps-[max(0.75rem,env(safe-area-inset-left))] pe-[max(0.75rem,env(safe-area-inset-right))] sm:px-4">
      <div className={`pointer-events-auto mx-auto grid max-w-md ${hideWallet ? "grid-cols-3" : "grid-cols-4"} gap-1 max-[359px]:gap-0.5 rounded-[28px] border border-[#E8DCCB] bg-[#FBF7F0] p-[7px] shadow-[0_10px_28px_rgba(46,33,26,0.14),0_2px_8px_rgba(46,33,26,0.06)]`}>
      {destinations.filter(({ screen: destination }) => !(hideWallet && destination === "wallet")).map(({screen: destination, icon}) => {
        const name = t.tabs[destination];
        const selected = active === destination;
        const badge = destination === "messages" && unread;
        return <button key={destination} type="button" onClick={() => go(destination)} aria-current={selected ? "page" : undefined} aria-label={badge ? t.unreadMessages : name} data-selected={selected ? "true" : undefined} className={`relative isolate flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 text-center overflow-hidden rounded-[22px] px-1 py-2 text-xs max-[359px]:px-2 [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2E211A] ${selected ? "bg-[#B5563A] font-bold text-[#FBF6EE]" : "font-medium text-[#5E5046] hover:bg-[#F3E2D8]/60"}`}>
          <span className="relative grid h-6 w-8 shrink-0 place-items-center"><Icon name={icon} className="size-[20px]" strokeWidth={selected ? 2.2 : 1.8} />{badge && <span className="absolute end-0.5 top-0 size-2.5 rounded-full border-2 border-[#FBF7F0] bg-[#B5563A]" />}</span><span className="max-[379px]:text-[13px] max-[339px]:text-xs">{name}</span>
        </button>;
      })}
      </div>
    </nav>}
  </div>;
}

const eventIcon = (item: CompanionItem): IconName => item.event?.kind === "flight" ? "plane" : item.event?.kind === "lodging" ? "bed" : item.kind === "travel" ? "route" : item.kind === "meal" ? "map-pin" : item.kind === "sight" ? "map-pin" : "list";

/**
 * Scrolls a newly saved "Added by you" item into view with a smooth scroll. The trip tab bar floats over the
 * bottom of the scroll area, so the item is placed above the tab bar (which already includes the safe-area inset).
 * Works the same in RTL: only vertical scrolling is used.
 */
function revealQuickAddItem(id: string) {
  const el = document.querySelector<HTMLElement>('[data-quickadd-item="' + CSS.escape(id) + '"]');
  if (!el) return;
  let scroller: HTMLElement | null = el.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
  const view = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const bar = document.querySelector<HTMLElement>('[data-testid="trip-tab-bar"]');
  const barTop = bar ? bar.getBoundingClientRect().top : view.bottom;
  const safeBottom = Math.min(view.bottom, barTop) - 12;
  const safeTop = view.top + 12;
  const rect = el.getBoundingClientRect();
  let delta = 0;
  if (rect.bottom > safeBottom) delta = rect.bottom - safeBottom;
  if (rect.top - delta < safeTop) delta = rect.top - safeTop;
  if (Math.abs(delta) < 1) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
  if (scroller) scroller.scrollBy({ top: delta, behavior });
  else window.scrollBy({ top: delta, behavior });
}

export function FamilySchedule({ title: _title, dates, days, selected, today, isToday, items, next, current, timeZone, finished, preview, select, open, actions, extras, pictures, walletGroups, onWallet, openDocument, quickAdd, hideWallet = false }: {
  title: string; dates: string; days: CompanionDay[]; selected: number; today: number; isToday: boolean; items: CompanionItem[];
  next: number | null; current: number | null; timeZone?: string; finished?: boolean; preview: boolean;
  select: (day: number) => void; open: (day: number, item: number) => void; actions: (item: CompanionItem) => ReactNode; extras?: ReactNode; pictures?: { cover?: string; photos: { src: string; label: string }[] }; walletGroups: CompanionWalletGroup[]; onWallet: () => void; hideWallet?: boolean; openDocument: (file: NonNullable<CompanionWalletRow["attachments"]>[number]) => ReactNode;
  /** Quick add (app 2.1.0 parity): the trip's share id, where its own items are kept in this browser, and the Wallet scope for tickets. */
  quickAdd?: { shareId: string; tripKey: string; walletScope?: string };
}) {
  const t = useTripCopy();
  const lang = useTripLang();
  const [countdownToday, setCountdownToday] = useState("");
  useEffect(() => { setCountdownToday(new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())); }, []);
  const dayOf = (d: CompanionDay) => localDay(d, lang);
  const place = (p?: string) => p === "By air" ? t.byAir : localizeFlightLabel(p, lang);
  const day = days[selected] ?? days[0];
  const [showEarlier, setShowEarlier] = useState(false);
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [query, setQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<"all" | "schedule" | "documents" | "messages">("all");
  const searchKey = "wg-trip-search:" + (quickAdd?.shareId ?? "trip");
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".wg-scroll");
    if (!scroller) return;
    try { const top = Number(sessionStorage.getItem(searchKey + ":scroll") || "0"); if (top > 0) requestAnimationFrame(() => { scroller.scrollTop = top; }); } catch { /* ignore */ }
    const save = () => { try { sessionStorage.setItem(searchKey + ":scroll", String(scroller.scrollTop)); } catch { /* ignore */ } };
    scroller.addEventListener("scroll", save, { passive: true });
    return () => { save(); scroller.removeEventListener("scroll", save); };
  }, [searchKey]);
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(searchKey) || "null") as { query?: string; filter?: "all" | "schedule" | "documents" | "messages" } | null;
      if (!saved) return;
      if (typeof saved.query === "string") setQuery(saved.query);
      if (saved.filter === "all" || saved.filter === "schedule" || saved.filter === "documents" || saved.filter === "messages") setSearchFilter(saved.filter);
    } catch { /* ignore */ }
  }, [searchKey]);
  useEffect(() => {
    try { sessionStorage.setItem(searchKey, JSON.stringify({ query, filter: searchFilter })); } catch { /* ignore */ }
  }, [query, searchFilter, searchKey]);
  const [remoteHits, setRemoteHits] = useState<Array<{ type: string; id: string; title: string; traveler?: string | null; conversation?: string | null }>>([]);
  useEffect(() => {
    const code = quickAdd?.shareId;
    if (!code || !query.trim() || (searchFilter !== "messages" && searchFilter !== "documents" && searchFilter !== "all")) { setRemoteHits([]); return; }
    const handle = window.setTimeout(() => {
      fetch(`/api/trip-group/search?code=${encodeURIComponent(code)}&q=${encodeURIComponent(query.trim())}&filter=${searchFilter}`, { cache: "no-store" })
        .then((res) => res.ok ? res.json() : { results: [] })
        .then((body: { results?: Array<{ type: string; id: string; title: string }> }) => setRemoteHits((body.results ?? []).filter((hit) => hit.type === "messages" || hit.type === "documents")))
        .catch(() => setRemoteHits([]));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [query, searchFilter, quickAdd?.shareId]);
  const [mapOpen, setMapOpen] = useState(false);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = (values: (string | undefined)[]) => terms.every(term => values.join(" ").toLocaleLowerCase().includes(term));
  const results = terms.length ? days.flatMap((d, di) => d.items.flatMap((item, i) => matches([item.title, item.place, item.note, item.time, d.name, d.date]) ? [{ item, di, i, day: dayOf(d).name }] : [])) : [];
  const quickAddKey = quickAdd?.tripKey ?? "";
  const [myItems, setMyItems] = useQuickAddItems(quickAddKey);
  const hiddenState = useHiddenDays(quickAdd?.shareId);
  const mineHits = terms.length ? myItems.filter((m) => matches([m.title, m.place, m.notes])) : [];
  const walletHits = terms.length ? walletGroups.flatMap((g) => g.rows.filter((r) => matches([r.title, r.ref, r.sub, r.address, g.name])).map((r) => ({ row: r, group: g.name }))) : [];
  const files = terms.length ? walletGroups.flatMap(g => g.rows.flatMap(r => (r.attachments ?? []).filter(a => matches([r.title, r.address, a.name])).map(a => ({ file: a, title: r.title })))) : [];
  const upcoming = isToday ? items[current ?? next ?? -1] : undefined;
  const markers: MapMarker[] = items.flatMap((item,i) => {
    const point = coordinatesToPoint(item.coordinates);
    const photo = pictures?.photos.find((row) => row.label && (row.label === item.title || row.label === item.place))?.src;
    return point && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180 ? [{id:String(i), name:localizeTitle(item.title, lang), kind:item.event?.kind === "lodging" ? "stay" : "attraction", photo, ...point}] : [];
  });
  const visibleFrom = isToday ? Math.max(0, current ?? next ?? 0) : 0;
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [travelMinutes, setTravelMinutes] = useState(0);
  const [leadMinutes, setLeadMinutes] = useState(180);
  useEffect(() => {
    const code = quickAdd?.shareId;
    if (!code || code === "12345678") return;
    fetch(`/api/trip-group/airport-lead?code=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then((res) => res.ok ? res.json() : null)
      .then((body: { leadMinutes?: number } | null) => {
        const value = body?.leadMinutes;
        if (typeof value === "number" && Number.isInteger(value) && value >= 30 && value <= 600) setLeadMinutes(value);
      })
      .catch(() => undefined);
  }, [quickAdd?.shareId]);
  useEffect(() => {
    const saved = Number(window.localStorage.getItem("wgi-travel-minutes") || "0");
    if (Number.isFinite(saved) && saved >= 0 && saved <= 600) setTravelMinutes(saved);
  }, []);
  // After a save, the id of the new item to bring into view once the sheet closes (phones: above the tab bar).
  const quickAddReveal = useRef<string | null>(null);
  const quickAddBefore = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (quickAddOpen || !quickAddReveal.current) return;
    const id = quickAddReveal.current;
    quickAddReveal.current = null;
    const frame = requestAnimationFrame(() => revealQuickAddItem(id));
    return () => cancelAnimationFrame(frame);
  }, [quickAddOpen, myItems]);
  const quickAddNear = (() => { for (const d of days) for (const item of d.items) { const p = quickAddPoint(item.coordinates); if (p) return p; } return null; })();
  const dayStrip = useRef<HTMLDivElement>(null);
  useEffect(() => { const selectedDay = dayStrip.current?.children[selected] as HTMLElement | undefined; if (selectedDay && dayStrip.current) dayStrip.current.scrollLeft = Math.max(0, selectedDay.offsetLeft - 8); }, [selected]);
  const sampleMessageHits = preview && terms.length && (searchFilter === "all" || searchFilter === "messages")
    ? Object.entries(TRIP_COPY[lang].samples).flatMap(([channel, lines]) => lines.flatMap((text, index) => matches([text]) ? [{ id: channel + ":" + index, text, sender: index === 0 ? "Miriam" : "David", channel: TRIP_COPY[lang].channels[channel] ?? channel }] : []))
    : [];
  const searchHitCount = ((searchFilter === "all" || searchFilter === "schedule") ? results.length + mineHits.length : 0) + (!hideWallet && (searchFilter === "all" || searchFilter === "documents") ? walletHits.length : 0) + ((searchFilter === "all" || searchFilter === "documents") ? files.length : 0) + remoteHits.length + sampleMessageHits.length;
  return <div className="space-y-4 px-4 pb-6 pt-4">
    {findBookingGaps(days).length > 0 && <section data-testid="empty-booking" lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-4 text-sm"><p className="font-semibold">{lang === "he" ? "עדיין להזמין" : lang === "es" ? "Pendiente de reservar" : "Still to book"}</p><ul className="mt-2 space-y-1">{findBookingGaps(days).map((gap, i) => <li key={i}><a className="font-semibold underline" href={bookingGapHref(gap)}>{bookingGapLabel(gap, lang)}</a></li>)}</ul></section>}
    {days[selected]?.meetingPoint ? <section data-testid="day-meeting-point" lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-4 text-sm"><p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)]">{lang === "he" ? "נקודת מפגש" : lang === "es" ? "Punto de encuentro" : "Meeting point"}</p><p className="mt-1" dir="auto">{days[selected]?.meetingPoint}</p>{!preview && <a href="/itinerary" className="mt-2 inline-flex min-h-11 items-center font-semibold underline">{lang === "he" ? "שינוי" : lang === "es" ? "Cambiar" : "Change"}</a>}</section> : !preview ? <p className="px-1"><a data-testid="day-meeting-point-change" href="/itinerary" className="inline-flex min-h-11 items-center text-sm font-semibold underline">{lang === "he" ? "נקודת מפגש · שינוי" : lang === "es" ? "Punto de encuentro · Cambiar" : "Meeting point · Change"}</a></p> : null}
    <section data-testid="trip-summary" className="rounded-[18px] bg-[#241A14] p-4 text-[#FBF6EE]">
      <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-start sm:gap-3">
        <div className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-[12px] bg-white/10"><Icon name="suitcase" className="h-[22px] w-[22px] text-[#E8C9B4]" /></div>
        <div className="w-full min-w-0 sm:flex-1">{finished ? <p dir="auto" className="text-base font-semibold text-[#FBF6EE]">{t.tripFinished}</p> : (() => { const flight = days.flatMap((day) => day.items).find((item) => item.whenLabel || item.title.includes("→")); const summary = flight ? (localizeFlightLabel(flight.whenLabel || flight.title, lang)) : (days[0]?.items[0]?.title ?? ""); return summary ? <p dir="auto" className="whitespace-pre-line text-sm font-semibold text-[#FBF6EE]">{summary}</p> : null; })()}<span hidden>{formatTripRange(days[0]?.date, days[days.length - 1]?.date, lang) || dates}</span></div></div>
    </section>
    {!terms.length && !finished && <details className="rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-4"><summary className="min-h-11 cursor-pointer font-semibold">{lang === "he" ? <span lang="he" dir="rtl">מוכנים לטיול?</span> : lang === "es" ? "¿Listo para tu viaje?" : "Ready for your trip?"}</summary><ul className="mt-2 list-disc space-y-1 ps-5 text-sm">{(() => {
      const flight = days.flatMap((day) => day.items).find((item) => item.whenLabel || item.title.includes("→"));
      const rows = walletGroups.flatMap((group) => group.rows);
      const missing = rows.filter((row) => (row.stopKind === "flight" || row.stopKind === "lodging" || row.stopKind === "activity") && !(row.attachments && row.attachments.length));
      const files = rows.flatMap((row) => row.attachments ?? []);
      return <>
        <li>{flight ? (localizeFlightLabel(flight.whenLabel || flight.title, lang)) : "No departure entered yet."}</li>
        <li lang={lang === "he" ? "he" : undefined} dir={lang === "he" ? "rtl" : undefined}>{(() => { const passes = files.filter((file) => /boarding/i.test(file.name ?? "")).length; const hotelFiles = rows.filter((row) => row.stopKind === "lodging" && (row.attachments?.length ?? 0) > 0).length; const bits = []; if (passes) bits.push(lang === "he" ? (preview ? "כרטיס עלייה למטוס אחד לדוגמה" : passes + " כרטיסי עלייה למטוס") : lang === "es" ? (passes + (preview ? " tarjeta de embarque de ejemplo" : " tarjeta de embarque") + (passes === 1 ? "" : "s")) : (passes + (preview ? " sample" : "") + " boarding pass" + (passes === 1 ? "" : "es"))); if (!hotelFiles) bits.push(lang === "he" ? "אין אישור מלון" : lang === "es" ? "Sin confirmación del hotel" : "No hotel confirmation"); if (!bits.length) bits.push(files.length ? files.length + " trip file" + (files.length === 1 ? "" : "s") : "No tickets or confirmations on this trip"); return bits.join(" · "); })()} <button type="button" onClick={onWallet} className="font-semibold underline">{lang === "he" ? <span lang="he" dir="rtl">ארנק</span> : lang === "es" ? "Billetera" : "Wallet"}</button></li>
        {missing.length > 0 && <li lang={lang === "he" ? "he" : undefined} dir={lang === "he" ? "rtl" : undefined}><span className="font-semibold">{lang === "he" ? "חסרים כרטיסים או אישורים" : lang === "es" ? "Faltan billetes o confirmaciones" : "Missing tickets or confirmations"}</span><ul className="mt-1 list-disc space-y-0.5 ps-5">{missing.map((row) => <li key={(row.id ?? row.title) + (row.stopKind ?? "")}>{row.stopKind === "flight" ? (lang === "he" ? "טיסה" : lang === "es" ? "Vuelo" : "Flight") : row.stopKind === "lodging" ? (lang === "he" ? "מלון" : lang === "es" ? "Hotel" : "Hotel") : (lang === "he" ? "פעילות" : lang === "es" ? "Actividad" : "Activity")}{" · "}{row.stopKind === "flight" ? localizeFlightLabel(row.title, lang) : localizeTitle(row.title, lang)}</li>)}</ul></li>}
        <li lang={lang === "he" ? "he" : undefined} dir={lang === "he" ? "rtl" : undefined}>{files.length ? lang === "he" ? (files.length === 1 ? "קובץ טיול אחד מופיע בארנק." : files.length + " קובצי טיול מופיעים בארנק.") : lang === "es" ? (files.length + (files.length === 1 ? " archivo del viaje en la billetera." : " archivos del viaje en la billetera.")) : String(files.length) + " trip file" + (files.length === 1 ? "" : "s") + " listed in Wallet." : "No trip files to save offline yet."} <button type="button" onClick={onWallet} className="font-semibold underline">{files.length ? (lang === "he" ? <span lang="he" dir="rtl">שמירת הטיול במכשיר</span> : lang === "es" ? "Guardar este viaje sin conexión" : "Save this trip offline") : (lang === "he" ? <span lang="he" dir="rtl">הוספת מסמך</span> : lang === "es" ? "Agregar un documento" : "Add a document")}</button></li>
        <li><a href="#packing" className="font-semibold underline">{lang === "he" ? <span lang="he" dir="rtl">רשימת אריזה</span> : lang === "es" ? "Lista de equipaje" : "Packing checklist"}</a></li>
      </>;
    })()}</ul></details>}
    {!terms.length && upcoming && <section className="rounded-xl border border-[#B5563A] bg-white p-4"><p className="text-sm font-bold text-[#9A4529]">{current !== null ? t.happeningNow : t.nextUp}</p><button type="button" onClick={() => open(selected,current ?? next!)} className="mt-2 block min-h-11 w-full text-start"><strong dir="auto" className="block text-lg">{isolateLatin(localizeTitle(upcoming.title, lang), lang)}</strong><span dir="auto" className="text-sm text-[#5E5046]">{formatClock(upcoming.time, lang)}{upcoming.timeZone ? " · " + zoneName(upcoming.timeZone, lang) : ""} · {isolateLatin(place(upcoming.place), lang)}</span></button>{actions(upcoming)}</section>}
    <section className="rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-3">
      <label className="sr-only" htmlFor="family-trip-search">{parityCopy(lang).searchPh}</label>
      <div className="flex items-center gap-2"><Icon name="search" className="size-5 shrink-0 text-slate-500" /><span className="relative min-w-0 flex-1"><input id="family-trip-search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={parityCopy(lang).searchPh} aria-label={parityCopy(lang).searchPh} className="min-h-11 w-full min-w-0 rounded-lg border border-slate-300 px-3 text-base" /><span aria-hidden="true" className="wg-search-placeholder pointer-events-none absolute inset-0 hidden items-center px-3 text-slate-500">{parityCopy(lang).searchPh}</span></span></div>
      <div className="mt-2 flex flex-wrap gap-2" role="tablist" aria-label="Search filters">{((lang === "he" ? [["all","הכול"],["schedule","לוח זמנים"],["documents","מסמכים"],["messages","הודעות"]] : lang === "es" ? [["all","Todo"],["schedule","Horario"],["documents","Documentos"],["messages","Mensajes"]] : [["all","All"],["schedule","Schedule"],["documents","Documents"],["messages","Messages"]]) as ReadonlyArray<readonly ["all" | "schedule" | "documents" | "messages", string]>).map(([id,label]) => <button key={id} type="button" role="tab" aria-selected={searchFilter===id} onClick={() => setSearchFilter(id)} className={`min-h-11 rounded-full px-3 text-sm font-semibold ${searchFilter===id ? "bg-[#B5563A] text-white" : "border border-slate-300"}`}>{lang === "he" ? <span lang="he" dir="rtl">{label}</span> : label}</button>)}</div>
      {terms.length > 0 && <div className="mt-3 space-y-2" aria-live="polite">
        {remoteHits.map((hit) => <button lang={lang} dir={lang === "he" ? "rtl" : "ltr"} key={hit.type + hit.id} type="button" onClick={() => { if (hit.type === "messages") window.dispatchEvent(new CustomEvent("wg-open-message", { detail: { id: hit.id, channel: hit.conversation } })); else if (hit.type === "documents") onWallet(); }} className="block min-h-11 w-full rounded-lg bg-slate-50 p-3 text-start"><strong className="block">{hit.title}</strong><span className="text-xs text-[#5E5046]">{hit.type === "documents" ? (lang === "he" ? "מסמך" : lang === "es" ? "Documento" : "Document") : [lang === "he" ? "הודעה" : lang === "es" ? "Mensaje" : "Message", hit.conversation, hit.traveler].filter(Boolean).join(" · ")}</span></button>)}
        {sampleMessageHits.map((hit) => <button lang={lang} dir={lang === "he" ? "rtl" : "ltr"} key={hit.id} type="button" onClick={() => window.dispatchEvent(new CustomEvent("wg-open-message", { detail: { channel: hit.id.split(":")[0], id: "sample-" + hit.id.replace(":", "-") } }))} className="block min-h-11 w-full rounded-lg bg-slate-50 p-3 text-start"><strong className="block">{hit.text}</strong><span className="text-xs text-[#5E5046]">{[lang === "he" ? "הודעה" : lang === "es" ? "Mensaje" : "Message", hit.channel, hit.sender].filter(Boolean).join(" · ")}</span></button>)}
        <p lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="text-sm text-[#5E5046]">{searchHitCount ? (searchHitCount === 1 ? (lang === "he" ? "תוצאה אחת" : lang === "es" ? "1 resultado" : "1 result") : fill(t.results, { n: searchHitCount })) : parityCopy(lang).none}</p>
        {(searchFilter === "all" || searchFilter === "schedule") && results.map(({item, di, i, day}) => <button lang={lang} dir={lang === "he" ? "rtl" : "ltr"} key={di + ":" + i} type="button" onClick={() => open(di,i)} className="block min-h-11 w-full rounded-lg bg-slate-50 p-3 text-start"><strong className="block text-sm">{isolateLatin(localizeTitle(item.title, lang), lang)}</strong><span className="text-xs text-[#5E5046]">{[lang === "he" ? "לוח זמנים" : lang === "es" ? "Horario" : "Schedule", day, (item.whenLabel ? localizeFlightLabel(item.whenLabel, lang) : formatClock(item.time, lang)), localizeFlightLabel(item.place, lang)].filter(Boolean).join(" · ")}</span></button>)}
        {(searchFilter === "all" || searchFilter === "schedule") && mineHits.map((m) => <p key={m.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong className="block">{m.title}</strong><span className="text-xs text-[#5E5046]">{[m.place, m.start].filter(Boolean).join(" · ")}</span></p>)}
        {!hideWallet && (searchFilter === "all" || searchFilter === "documents") && walletHits.map(({ row, group }) => <button key={(row.id ?? row.title) + group} type="button" onClick={onWallet} className="block min-h-11 w-full rounded-lg bg-slate-50 p-3 text-start"><strong className="block text-sm">{row.title}</strong><span className="text-xs text-[#5E5046]">{group}{row.ref ? " · " + row.ref : ""}</span></button>)}
        {!hideWallet && searchFilter !== "messages" && <button type="button" onClick={onWallet} aria-label={t.findUploads} title={t.findUploads} className="grid size-11 place-items-center rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7]"><Icon name="list" className="size-5" /></button>}
        {(searchFilter === "all" || searchFilter === "documents") && files.map(({file,title}) => <div key={file.id + title} className="rounded-lg bg-slate-50 p-3 text-left"><p className="text-xs text-[#5E5046]">{title} · {t.wallet}</p>{openDocument(file)}</div>)}
      </div>}
    </section>

    <section aria-label={t.chooseDay}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={t.schedule} data-testid="today-itinerary-toggle" className="inline-flex min-h-11 items-center rounded-full bg-[#EEE6DA] p-1">
          <button
            type="button"
            role="tab"
            aria-selected={selected === today}
            onClick={() => select(today)}
            className={`min-h-9 rounded-full px-4 text-xs font-semibold transition ${selected === today ? "bg-[#2E211A] text-[#FBF6EE]" : "text-[#5E5046] hover:text-[#2E211A]"}`}
          >
            {preview || finished || !days[today]?.today ? t.firstDay : t.today}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={selected !== today}
            onClick={() => select(selected === today && days.length > 1 ? (today + 1 < days.length ? today + 1 : 0) : selected)}
            className={`min-h-9 rounded-full px-4 text-xs font-semibold transition ${selected !== today ? "bg-[#2E211A] text-[#FBF6EE]" : "text-[#5E5046] hover:text-[#2E211A]"}`}
          >
            {t.schedule}
          </button>
        </div>
        {tripCountdown(days, lang, countdownToday) && <span data-testid="trip-countdown" lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="shrink-0 whitespace-nowrap rounded-full border border-[#B5563A]/40 bg-[#F3E2D8] px-3 py-1 text-xs font-semibold text-[#9A4529]">{tripCountdown(days, lang, countdownToday)}</span>}
        <label className="ms-auto min-w-0 max-w-full"><span className="sr-only">{t.allDays}</span><select aria-label={t.allDays} value={selected} onChange={e => select(Number(e.target.value))} className="min-h-11 w-full min-w-0 max-w-full rounded-[14px] border border-[#E8DCCB] bg-[#FFFCF7] px-3 text-xs font-semibold text-[#2E211A]"><option value={selected}>{t.allDays}</option>{days.map((d,i) => i !== selected ? <option key={i} value={i}>{dayOf(d).name}</option> : null)}</select></label>
      </div>
      <div className="flex items-center gap-1.5">
      <button type="button" aria-label={t.prevDay} disabled={selected===0} onClick={()=>select(selected-1)} className="grid size-11 shrink-0 place-items-center rounded-[14px] border border-[#E8DCCB] bg-[#FFFCF7] text-xl text-[#2E211A] disabled:opacity-40"><span className="rtl:-scale-x-100">‹</span></button>
      <div ref={dayStrip} className="relative flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
        {days.map((d, i) => hiddenState.hidden.includes(d.date ?? "") ? null : <button key={d.date ?? i} type="button" aria-label={dayOf(d).name} aria-pressed={i === selected} data-testid={i === selected ? "day-chip-active" : "day-chip"} onClick={() => select(i)} className={`flex min-h-[76px] min-w-[56px] shrink-0 flex-col items-center justify-center gap-1 rounded-[18px] border px-2 transition ${i === selected ? "border-[#B5563A] bg-[#B5563A] text-[#FBF6EE]" : "border-[#E8DCCB] bg-[#FFFCF7] text-[#2E211A] hover:border-[#B5563A]/40"}`}><span className={`text-[11px] font-semibold uppercase tracking-[0.06em] ${i === selected ? "text-[#FBF6EE]/90" : "text-[#5E5046]"}`}>{dayOf(d).dow}</span><span className="font-serif text-xl font-semibold leading-none">{d.dom}</span>{i === today && !preview && !finished && <span className={`size-1.5 rounded-full ${i === selected ? "bg-[#FBF6EE]" : "bg-[#B5563A]"}`} />}</button>)}
      </div>
      <button type="button" aria-label={t.nextDay} disabled={selected===days.length-1} onClick={()=>select(selected+1)} className="grid size-11 shrink-0 place-items-center rounded-[14px] border border-[#E8DCCB] bg-[#FFFCF7] text-xl text-[#2E211A] disabled:opacity-40"><span className="rtl:-scale-x-100">›</span></button>
      </div>
    </section>
    <section aria-label={t.dailyItin}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="max-w-full" style={{ minWidth: "min-content" }}><h2 className="text-lg font-bold">{isToday ? t.today + " · " : ""}{dayOf(day).name}</h2><p className="mt-1 text-sm text-[#5E5046]">{fill(t.dayOf, { n: selected + 1, total: days.length })}{items.some(item => item.timeZone && item.timeZone !== timeZone) ? " · " + t.localTimes : timeZone ? " · " + zoneName(timeZone, lang) : ""}</p><DayForecast coordinates={items.find((item) => item.coordinates)?.coordinates || days.flatMap((d) => d.items).find((item) => item.coordinates)?.coordinates} date={day.date} /></div><div className="ms-auto flex shrink-0 items-center gap-1">{quickAdd && !terms.length && <QuickAddButton label={QUICK_ADD_COPY[lang].open} onOpen={() => { quickAddBefore.current = new Set(myItems.map((m) => m.id)); setQuickAddOpen(true); }} />}</div></div>
      <button type="button" aria-expanded={mapOpen} aria-label={mapOpen ? t.mapHide : t.mapShow} title={mapOpen ? t.mapHide : t.mapShow} onClick={() => setMapOpen(v => !v)} className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] px-3 text-sm font-semibold"><Icon name="map" className="size-5" />{lang === "he" ? <span lang="he" dir="rtl">מפה והוראות הגעה</span> : lang === "es" ? "Mapa e indicaciones" : "Map & directions"}</button>
      {mapOpen && <div className="mb-3 space-y-2 rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-3">{(markers.length > 0 || myLocation) && <DayMapPins markers={myLocation ? [...markers, { id: "my-location", name: lang === "he" ? "המיקום שלי" : lang === "es" ? "Mi ubicación" : "My location", kind: "center", lat: myLocation.lat, lng: myLocation.lng }] : markers} height={280} />}<span lang={lang} dir={lang === "he" ? "rtl" : "ltr"}><MyLocationButton lang={lang} onLocated={setMyLocation} /></span>{items.filter(item => item.place && item.kind !== "travel").map((item,i) => <div key={i} className="border-b border-[#E8DCCB]/70 pb-2 last:border-0"><p className="font-semibold">{isolateLatin(localizeTitle(item.title, lang), lang)}</p><p className="text-sm text-[#5E5046]">{localizeFlightLabel(item.place, lang)}</p>{actions(item)}</div>)}{!items.some(item => item.place && item.kind !== "travel") && <p className="text-sm text-[#5E5046]">{t.noLocations}</p>}</div>}
      {day.guideNote && <p className="mb-3 rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-3 text-sm leading-relaxed">{day.guideNote}</p>}
      {day.shabbosNote && <p className="mb-3 rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-3 text-sm leading-relaxed">{day.shabbosNote}</p>}
      <div className="space-y-2">
        {visibleFrom > 0 && <button type="button" aria-expanded={showEarlier} onClick={() => setShowEarlier(value => !value)} className="min-h-11 w-full rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] px-3 text-left text-sm font-semibold">{showEarlier ? t.hideEarlier : t.earlierToday + " · " + visibleFrom}<span className="float-end" aria-hidden="true">{showEarlier ? "−" : "+"}</span></button>}
        {items.map((item, i) => {
          if (!showEarlier && i < visibleFrom) return null;
          const status = isToday && i === current ? t.happeningNow : isToday && i === next ? t.nextUp : "";
          const links = actions(item);
          const prev = i > 0 ? items[i - 1] : undefined;
          const endClock = item.endTime || wallClockOf(item.endLocal);
          return <div key={item.event?.id ?? i} className="space-y-2">{item.layoverMinutes ? <LayoverPill minutes={item.layoverMinutes} /> : prev && <LayoverPill prev={prev} next={item} dayDate={day.date} />}<article className={`overflow-hidden rounded-[18px] border bg-[#FFFCF7] ${status ? "border-[#B5563A]" : "border-[#E8DCCB]"}`}>
            <button type="button" onClick={() => open(selected, i)} className="flex min-h-[86px] w-full flex-col items-start gap-2.5 p-3.5 text-start hover:bg-[#F3E2D8]/30 sm:flex-row sm:gap-3">
              <span className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-xl bg-[#F3E2D8]"><Icon name={eventIcon(item)} className="h-[20px] w-[20px]" /></span>
              <span className="w-full min-w-0 sm:flex-1">
                <span lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-[#5E5046]">{item.whenLabel ? <span className="whitespace-pre-line">{localizeFlightLabel(item.whenLabel, lang)}</span> : <>{item.title.startsWith("Staying tonight:") ? (item.time ? ((lang === "he" ? "צ׳ק-אין " : lang === "es" ? "Check-in " : "Check-in ") + formatClock(item.time, lang)) : (lang === "he" ? "שעת הצ׳ק-אין לא צוינה" : lang === "es" ? "Hora de check-in no indicada" : "Check-in time not provided")) : (formatClock(item.time, lang) || t.anytime)}{endClock && endClock !== item.time && (item.kind === "sight" || item.kind === "meal" || item.kind === "travel") ? ` – ${formatClock(endClock, lang)}` : ""}{item.time && item.timeZone && <span className="text-xs font-normal">{zoneName(item.timeZone, lang)}</span>}</>}{status && <span className="rounded-full bg-[var(--accent-tint)] px-2 py-0.5 text-[var(--accent-tint-text)]">{status}</span>}</span>
                <span dir="auto" className="mt-1 block text-[15px] font-bold leading-snug">{isolateLatin(localizeTitle(item.title, lang), lang)}</span>{item.kind === "travel" && item.arriveNote && !item.cancelled && leaveByClock(item.time, 0, leadMinutes) && <span data-testid="time-to-leave" lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="mt-1 block text-xs font-semibold text-[#5E5046]">{travelMinutes > 0 ? leaveByLabel(lang) : (lang === "he" ? "להיות בשדה התעופה עד" : lang === "es" ? "Estar en el aeropuerto antes de" : "Be at the airport by")} {formatClock(leaveByClock(item.time, travelMinutes > 0 ? travelMinutes : 0, leadMinutes)!, lang)}</span>}
                {item.cancelled && <span data-flight-cancelled="true" lang={lang} dir="auto" className="mt-1 inline-block rounded-full border border-red-800 bg-red-50 px-2 py-0.5 text-xs font-bold text-red-800">{lang === "he" ? "בוטלה" : lang === "es" ? "Cancelado" : "Canceled"}</span>}{item.place && <span dir="auto" className="mt-1 block text-sm leading-snug text-[#5E5046]">{isolateLatin(place(item.place), lang)}</span>}
                {item.walk && <span dir="auto" className="mt-1 block text-xs font-semibold text-[#5E5046]">{localizeTravelLeg(item.walk, lang)}</span>}
                {item.note?.startsWith("Timing conflict:") && <span dir="auto" className="mt-1 block text-xs font-semibold text-red-700">{localizeNote(item.note.split(". ")[0] + ".", lang)}</span>}
                {item.closedDayWarning && <span dir="auto" className="mt-1 block text-xs font-semibold text-red-700">{localizeNote(item.closedDayWarning.text, lang)}</span>}
              </span><span aria-hidden="true" className="self-center text-xl text-slate-500 rtl:-scale-x-100">›</span>
            </button>
            {item.kind === "travel" && item.arriveNote && !item.cancelled && (<details className="px-4 pb-2"><summary className="min-h-11 cursor-pointer text-sm font-semibold">{lang === "he" ? <span lang="he" dir="rtl">התאמת זמני שדה התעופה</span> : lang === "es" ? "Ajustar el horario del aeropuerto" : "Adjust airport timing"}</summary>
              <label className="block px-4 pb-2 text-xs text-[#5E5046]">Travel time to the airport (minutes)
                <input type="number" min={0} max={600} value={travelMinutes} onChange={(event) => { const next = Math.max(0, Math.min(600, Number(event.target.value) || 0)); setTravelMinutes(next); window.localStorage.setItem("wgi-travel-minutes", String(next)); }} className="ml-2 min-h-11 w-20 rounded border border-stone-300 px-2" />
              </label>
              <label className="block px-4 pb-2 text-xs text-[#5E5046]">Airport lead time (minutes)
                <input type="number" min={30} max={600} value={leadMinutes} onChange={(event) => { const next = Math.max(30, Math.min(600, Math.round(Number(event.target.value) || 180))); setLeadMinutes(next); const code = quickAdd?.shareId; if (code) void fetch("/api/trip-group/airport-lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, leadMinutes: next }) }); }} className="ml-2 min-h-11 w-20 rounded border border-stone-300 px-2" />
              </label>
            </details>)}

            {quickAdd?.shareId && item.event && (item.event.kind === "flight" || item.event.kind === "lodging" || item.event.kind === "activity") && (
              <div className="flex flex-wrap items-center gap-2 px-4 pb-2.5">
                <AddToGoogleWallet shareId={quickAdd.shareId} itemId={item.event.id} type={item.event.kind} locale={lang} />
                <a
                  href={`/i/${encodeURIComponent(quickAdd.shareId)}/calendar?item=${encodeURIComponent(`${item.event.kind}-${item.event.id}`)}`}
                  download
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#E8DCCB] bg-[#FBF7F0] px-3.5 text-xs font-semibold text-[#2E211A] hover:bg-[#F3E2D8]"
                >
                  <Icon name="calendar" className="size-4 text-[#9A4529]" />
                  <span lang={lang} dir={lang === "he" ? "rtl" : "ltr"}>{lang === "he" ? HEBREW_TRIP_WORDS.hebrew.addIcs : lang === "es" ? "Añadir al calendario (.ics)" : "Add to calendar (.ics)"}</span>
                </a>
                {(() => {
                  const dayIso = days[selected]?.date ?? "";
                  const dCompact = dayIso.replaceAll("-", "");
                  const nextIso = dayIso ? new Date(Date.parse(dayIso + "T00:00:00Z") + 86400000).toISOString().slice(0, 10).replaceAll("-", "") : "";
                  const gParams = new URLSearchParams({
                    action: "TEMPLATE",
                    text: item.title || _title,
                    ...(dCompact && nextIso ? { dates: `${dCompact}/${nextIso}` } : {}),
                    ...(item.place ? { location: item.place } : {}),
                  });
                  return (
                    <a
                      href={`https://calendar.google.com/calendar/render?${gParams.toString()}`}
                      target="_blank"
                      rel="noreferrer"
                      data-testid="item-google-calendar"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#E8DCCB] bg-[#FBF7F0] px-3.5 text-xs font-semibold text-[#2E211A] hover:bg-[#F3E2D8]"
                    >
                      <Icon name="calendar" className="size-4 text-[#9A4529]" />
                      <span lang={lang} dir={lang === "he" ? "rtl" : "ltr"}>{lang === "he" ? HEBREW_TRIP_WORDS.hebrew.gcalItem : "Google Calendar"}</span>
                    </a>
                  );
                })()}
              </div>
            )}
            {links && <div className="border-t border-[#E8DCCB]/70 px-4 py-1.5">{links}</div>}
          </article></div>;
        })}
        {!items.length && <p className="rounded-xl bg-white p-5 text-sm text-[#5E5046]">{t.nothing}</p>}
        {items.some((item) => Boolean(actions(item))) && <p dir="auto" className="px-1 text-xs leading-5 text-stone-600">{lang === "es" ? "White Glove y nuestros socios nunca piden datos de la tarjeta por chat, mensaje o WhatsApp. Si alguien lo hace, no pague; consulte primero con quien organiza su viaje." : lang === "he" ? <span lang="he" dir="rtl">White Glove והשותפים שלנו לעולם לא מבקשים פרטי כרטיס בצ׳אט, בהודעה או ב־WhatsApp. אם מישהו מבקש, אל תשלמו; בדקו קודם עם מי שמארגן את הטיול.</span> : "White Glove and our partners never ask for card details by chat, text or WhatsApp. If someone does, don't pay; check with your trip organizer first."}</p>}
      </div>
      {quickAdd && <QuickAddDayItems items={myItems} date={day?.date} tripKey={quickAdd.tripKey} walletScope={quickAdd.walletScope} walletShare={quickAdd.shareId} onChange={setMyItems} />}
      {quickAdd && <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} tripKey={quickAdd.tripKey} shareId={quickAdd.shareId} sample={preview}
        days={days} defaultDate={day?.date ?? null} timeZone={timeZone} near={quickAddNear} walletScope={quickAdd.walletScope} onSaved={(items) => { setMyItems(items); const added = items.find((m) => !quickAddBefore.current.has(m.id)); if (added) quickAddReveal.current = added.id; }} />}
    </section>
    {quickAdd && <ImportBookingBox shareId={quickAdd.shareId} tripKey={quickAdd.tripKey} start={days[0]?.date} end={days[days.length - 1]?.date} timeZone={timeZone} />}
    {quickAdd && day?.date && dayLooksEmpty(day) && !hiddenState.hidden.includes(day.date) && <button type="button" data-testid="remove-empty-day" aria-label={parityCopy(lang).remove} title={parityCopy(lang).remove} className="grid size-11 place-items-center rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7]" onClick={() => { const d = day.date!; void hiddenState.post("removeEmpty", d).then((ok) => { if (ok) hiddenState.setUndo(d); }); }}><Icon name="close" className="size-5" /></button>}
    {hiddenState.undo && <div data-testid="empty-day-undo" className="flex items-center justify-between gap-3 rounded-xl bg-[#2E211A] px-4 py-3 text-sm text-white"><span>{parityCopy(lang).removed}</span><button type="button" className="min-h-11 font-semibold underline" onClick={() => { const d = hiddenState.undo!; void hiddenState.post("restore", d).then(() => hiddenState.setUndo(null)); }}>{parityCopy(lang).undo}</button></div>}
    {extras}
  </div>;
}

export function AppSignOut() {
  const t = useTripCopy();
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
    } catch { setError(t.signOutFail); setBusy(false); }
  }
  return <><button type="button" onClick={() => void signOut()} disabled={busy} className="flex min-h-12 w-full items-center justify-center rounded-xl border border-red-200 bg-white px-4 font-semibold text-red-800 disabled:opacity-50">{busy ? t.signingOut : t.signOut}</button>{error && <p role="alert" className="text-sm text-red-800">{error}</p>}</>;
}

export function FamilyAccount({ name, profileHref, preview, signedIn, accountSignedIn = signedIn, onWallet, onUpdates, onAssistant, calendarHref, googleCalendarHref, packingScope, packingCode, personalCode, hideWallet = false, editSharedHref }: {
  name?: string; /** Where the avatar-and-name row leads (the profile); omitted when this traveler has no profile page. */ profileHref?: string; preview: boolean; signedIn: boolean; accountSignedIn?: boolean; onWallet: () => void; hideWallet?: boolean; onUpdates: () => void; onAssistant?: () => void; calendarHref?: string; googleCalendarHref?: string; packingScope?: string; packingCode?: string; personalCode?: string; editSharedHref?: string;
}) {
  const t = useTripCopy();
  const lang = useTripLang();
  const row = "flex min-h-14 w-full items-center justify-between gap-4 px-4 text-start text-sm font-semibold";
  const chev = <span aria-hidden="true" className="rtl:-scale-x-100">›</span>;
  return <div className="space-y-5 p-4">
    {(() => {
      const shown = preview ? t.sampleTraveler : name?.trim() || t.yourAccount;
      const inner = <><span aria-hidden="true" data-testid="you-avatar" className="grid size-14 shrink-0 place-items-center rounded-full bg-[#2E211A] text-lg font-bold text-white">{preview || !name?.trim() ? <Icon name="account" className="size-7" /> : personInitials(name)}</span>
        <span className="min-w-0 w-0 flex-1"><span dir="auto" data-testid="you-name" className="wg-you-name block max-w-full whitespace-normal break-normal font-[family-name:var(--font-display)] text-2xl font-normal leading-tight text-[#2E211A]">{shown}</span><span dir="auto" className="mt-0.5 block whitespace-normal break-words text-sm text-[#5E5046]">{profileHref ? t.editProfile : preview ? t.explore : signedIn ? t.signedIn : t.viewingShared}</span></span>
        {profileHref && chev}</>;
      const box = "flex min-h-[4.5rem] items-center gap-3 rounded-2xl border border-[#E8DCCB] bg-white p-4";
      return profileHref ? <Link href={profileHref} prefetch={false} data-testid="you-profile" className={box + " hover:bg-[#F7F4EE]"}>{inner}</Link> : <section className={box}>{inner}</section>;
    })()}
    {personalCode && <section className="rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] p-4"><h2 className="font-bold">{t.personalCodeTitle}</h2><p className="mt-1 text-sm text-[#5E5046]">{t.personalCodeBody}</p><input aria-label={t.personalCodeTitle} value={personalCode} readOnly onFocus={e=>e.target.select()} className="mt-3 min-h-11 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"/></section>}
    <div data-testid="joined-profile"><TravelerProfileCard localOnly={!accountSignedIn} /></div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] px-4 py-3"><span lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="text-sm font-semibold text-[#2E211A]">{lang === "he" ? HEBREW_TRIP_WORDS.hebrew.language : lang === "es" ? "Idioma" : "Language"}</span><LanguageSwitch /></div>
    <a href="/display" className="flex min-h-12 items-center justify-between rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7] px-4 text-sm font-semibold text-[#2E211A]">Display <span aria-hidden="true">›</span></a>
    <div><h2 className="mb-2 text-sm font-bold text-[#5E5046]">{t.tripSettings}</h2><div className="divide-y divide-slate-100 overflow-hidden rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7]">
      {editSharedHref && <Link href={editSharedHref} className={row}>Edit shared plans {chev}</Link>}
      <Link href="/app?enter=1" className={row}>{t.allTrips} {chev}</Link>
      <button onClick={onUpdates} className={row}>{t.notifUpdates} {chev}</button>
      {!hideWallet && <button onClick={onWallet} className={row}>{t.offlineTickets} {chev}</button>}
      {calendarHref && <a href={calendarHref} download className={row}>{t.calendar} {chev}</a>}
      {googleCalendarHref && <a href={googleCalendarHref} target="_blank" rel="noreferrer" data-testid="trip-google-calendar" className={row}><span lang={lang} dir={lang === "he" ? "rtl" : "ltr"}>{lang === "he" ? HEBREW_TRIP_WORDS.hebrew.gcalTrip : lang === "es" ? "Añadir a Google Calendar" : "Add to Google Calendar"}</span> {chev}</a>}
      <a data-testid="friend-flight-link" lang={lang} dir={lang === "he" ? "rtl" : "ltr"} href="/follow-flight?friend=1" className={row}>{lang === "he" ? "מעקב אחרי טיסה של חבר" : lang === "es" ? "Seguir el vuelo de un amigo" : "Follow a friend's flight"} {chev}</a>
      {onAssistant && <button onClick={onAssistant} className={row}>{t.assistant} {chev}</button>}
    </div></div>
    <div id="packing">{(packingScope || preview) && <PersonalPackingChecklist key={packingScope ?? "sample"} scope={packingScope ?? "sample"} preview={preview} code={packingScope ? packingCode : undefined} />}</div>
    {signedIn ? <AppSignOut /> : <Link href="/login?next=%2Fapp%3Fenter%3D1" className="flex min-h-12 items-center justify-center rounded-xl bg-[#2E211A] font-semibold text-white">{t.signIn}</Link>}
    <div><h2 className="mb-2 text-sm font-bold text-[#5E5046]">{t.help}</h2><div className="divide-y divide-slate-100 overflow-hidden rounded-[18px] border border-[#E8DCCB] bg-[#FFFCF7]">
      <Link href="/contact?app=1" className={row}>{t.contact} {chev}</Link>
      <Link href="/contact?app=1&amp;reason=app-feedback" className={row}>{t.suggest} {chev}</Link>
      <Link href="/privacy?app=1" prefetch={false} className={row}>{t.privacy} {chev}</Link>
      <Link href="/terms?app=1" className={row}>{t.terms} {chev}</Link>
      {signedIn && <Link href="/app/settings" className={row}>{t.manage} {chev}</Link>}
    </div></div>
    <p className="text-xs leading-relaxed text-[#5E5046]">{t.clearedNote}</p>
  </div>;
}
