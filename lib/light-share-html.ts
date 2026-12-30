/**
 * Signed-out share pages, rendered as HTML strings in the thin entry.
 * A miss no longer starts Next. Chrome (head scripts, navbar, footer) comes
 * from the build-time itinerary shell of the same language.
 */
import { buildDays, emptyItinerary, flightArrivalDate, formatKm, redactForTraveler, travelerSummary, type Itinerary, type ItinFlight } from "@/data/itinerary";
import { flightArrivalDayLabel, flightJourneyLabel, localizeFlightLabel, staySchedule } from "@/lib/schedule-times";
import { pageLang, SHARE_COPY, SUMMARY_LABELS } from "@/lib/page-lang";
import { sharedDisplayName, withoutTravelerContact } from "@/lib/public-share-identity";
import { travelerAttachments } from "@/lib/attachments";
import { normalizeId, redisPipeline, shareKey, withTrips } from "@/lib/account-core";
import { shareExpiryPassed } from "@/lib/share-expiry";
import type { StoredCrossing } from "@/lib/border-crossings";
import { borderCostForLegs } from "@/lib/border-legs";
import type { StoredAssumptions } from "@/lib/planner-settings";
import { tripProgress } from "@/lib/trip-progress";

type AssetsLike = { fetch(request: Request): Promise<Response> };
type Lang = "en" | "es" | "he";

const PLANE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" focusable="false"><path d="M10.5 13.5 3.5 11l1.2-1.2 5.6.7 4.5-4.5a1.6 1.6 0 0 1 2.3 2.3l-4.5 4.5.7 5.6L12 19.6l-2.5-7"></path><path d="M4.5 19.5 8 16"></path></svg>';
const BED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" focusable="false"><path d="M3 19v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7"></path><path d="M3 19v1.5"></path><path d="M21 19v1.5"></path><path d="M3 15h18"></path><rect x="5" y="10" width="5" height="4" rx="1.3"></rect></svg>';

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function shareFlightText(text: string, lang: string) {
  const localized = localizeFlightLabel(text, lang === "es" || lang === "he" ? lang : "en");
  if (lang !== "es" && lang !== "he") return localized;
  return localized.replace(/\b(\d{1,2}):(\d{2})\s*(AM|PM)\b/g, (_, h, m, ap) => {
    let n = Number(h);
    if (ap === "PM" && n !== 12) n += 12;
    if (ap === "AM" && n === 12) n = 0;
    return String(n).padStart(2, "0") + ":" + m;
  });
}

function markOrganizerTraveler(itin: Itinerary, ownerEmail: string): Itinerary {
  const owner = ownerEmail.trim().toLowerCase();
  if (!itin.travelers?.length || !owner) return itin;
  return { ...itin, travelers: itin.travelers.map((t) => (t.id === "organizer" || t.email?.trim().toLowerCase() === owner ? { ...t, isOrganizer: true } : t)) };
}

function parseStored<T>(raw: unknown): T | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  try { return JSON.parse(raw) as T; } catch { return undefined; }
}

type ShareMeta = { ownerEmail: string; expiry: string | null; at: number };
type ShareShellParts = { head: string; before: string; footer: string; tail: string };
type CrossingsCached = { crossings: Parameters<typeof borderCostForLegs>[0]; assume: ReturnType<typeof import("@/lib/planner-settings").mergeAssumptions>; at: number };

const SHARE_META_TTL_MS = 15_000;
const SHARE_CROSSINGS_TTL_MS = 60_000;
const shareMetaCache = new Map<string, ShareMeta>();
const SHARE_HTML_TTL_MS = 30_000;
const ANON_PREF_COOKIES = new Set(["wg-lang", "wg_lang", "wg-theme", "wg-big-text"]);

/**
 * True only when the request carries no session, traveler-door, admin, or
 * Authorization credentials — only optional display preference cookies.
 * Edge caching and pre-Redis TTL shortcuts are restricted strictly to these
 * anonymous signed-out requests so no viewer can ever receive another viewer's
 * HTML and signed-in organizers immediately see their own edits.
 */
export function isAnonymousShareRequest(request: Request): boolean {
  if (request.headers.get("authorization")) return false;
  const cookie = request.headers.get("cookie");
  if (!cookie || !cookie.trim()) return true;
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    const name = (eq >= 0 ? part.slice(0, eq) : part).trim();
    if (!name) continue;
    if (!ANON_PREF_COOKIES.has(name)) return false;
  }
  return true;
}

export function shareEdgeCacheKey(shareId: string, lang: Lang): string {
  return "https://wgi-light-share.internal/anon/" + encodeURIComponent(shareId) + "?lang=" + lang;
}
const shareHtmlCache = new Map<string, { rawSig: string; html: string; at: number }>();
const shareShellPartsCache = new Map<string, ShareShellParts>();
let shareCrossingsCache: CrossingsCached | null = null;

function rawFingerprint(accountRaw: string | null | undefined, recordRaw: string | null | undefined): string {
  const a = typeof accountRaw === "string" ? accountRaw : "";
  const r = typeof recordRaw === "string" ? recordRaw : "";
  return a.length + ":" + a.slice(0, 64) + ":" + a.slice(-64) + ":" + r.length + ":" + r.slice(0, 48);
}

async function resolveShareMeta(shareId: string, useMetaCache: boolean): Promise<{ ownerEmail: string; expiry: string | null } | null> {
  const now = Date.now();
  const cached = useMetaCache ? shareMetaCache.get(shareId) : undefined;
  if (cached && now - cached.at < SHARE_META_TTL_MS) {
    if (shareExpiryPassed(cached.expiry)) return null;
    return { ownerEmail: cached.ownerEmail, expiry: cached.expiry };
  }
  const first = await redisPipeline<string | null>([
    ["GET", shareKey(shareId)],
    ["GET", "white-glove:share-expiry:" + shareId],
  ]);
  const share = parseStored<{ ownerEmail: string; kind?: string }>(first?.[0]);
  const ownerEmail = share?.ownerEmail;
  if (!ownerEmail || share?.kind === "self") return null;
  const expiryStored = parseStored<{ until?: string }>(first?.[1]);
  const expiry = expiryStored?.until && /^\d{4}-\d{2}-\d{2}$/.test(expiryStored.until) ? expiryStored.until : null;
  if (shareExpiryPassed(expiry)) return null;
  if (shareMetaCache.size >= 128) shareMetaCache.clear();
  shareMetaCache.set(shareId, { ownerEmail, expiry, at: now });
  return { ownerEmail, expiry };
}

async function loadSignedOutShareRaw(shareId: string, useMetaCache: boolean): Promise<{ ownerEmail: string; accountRaw: string | null; recordRaw: string | null; rows: Array<string | null> | undefined; rawSig: string } | null> {
  const meta = await resolveShareMeta(shareId, useMetaCache);
  if (!meta) return null;
  const owner = normalizeId(meta.ownerEmail);
  const needCrossings = !shareCrossingsCache || Date.now() - shareCrossingsCache.at >= SHARE_CROSSINGS_TTL_MS;
  const cmds: string[][] = [
    ["GET", "white-glove:account-data:" + owner],
    ["GET", "white-glove:account:" + owner],
  ];
  if (needCrossings) {
    cmds.push(["GET", "white-glove:border-crossings"], ["GET", "white-glove:planner-assumptions"]);
  }
  const second = await redisPipeline<string | null>(cmds);
  const accountRaw = second?.[0] ?? null;
  const recordRaw = second?.[1] ?? null;
  return {
    ownerEmail: meta.ownerEmail,
    accountRaw,
    recordRaw,
    rows: needCrossings ? (second ?? undefined) : undefined,
    rawSig: rawFingerprint(accountRaw, recordRaw),
  };
}

function parseLoadedShare(shareId: string, raw: { ownerEmail: string; accountRaw: string | null; recordRaw: string | null }): { itinerary: Itinerary; ownerName?: string } | null {
  const data = parseStored<import("@/lib/account-store").AccountData>(raw.accountRaw) ?? { route: [], favorites: [] };
  const record = parseStored<{ name?: string }>(raw.recordRaw);
  const trip = withTrips(data).trips.find((t) => t.shareId === shareId);
  const itinerary = trip?.travelerPublication?.itinerary ?? trip?.itinerary ?? data.itinerary;
  if (!itinerary) return null;
  const marked = markOrganizerTraveler(itinerary, raw.ownerEmail);
  const redacted = travelerAttachments(redactForTraveler(marked, "", { individual: true }));
  return { itinerary: redacted, ownerName: record?.name };
}

function shellKey(lang: Lang): string {
  return lang === "en" ? "itinerary" : "itinerary_lang_" + lang;
}

function between(html: string, start: string, end: string): string | null {
  const a = html.indexOf(start);
  if (a < 0) return null;
  const b = html.indexOf(end, a);
  if (b < 0) return null;
  return html.slice(a, b + end.length);
}

function shareHead(shell: string): string {
  let head = shell.slice(0, shell.indexOf("</head>") + 7);
  head = head.replace(/<title>[^<]*<\/title>/, "<title>A shared itinerary | White Glove Itineraries</title>");
  head = head.replace(/<meta name="description" content="[^"]*"\/>/, '<meta name="description" content="An itinerary shared with you."/>');
  head = head.replace(/<meta property="og:title" content="[^"]*"\/>/, '<meta property="og:title" content="A shared itinerary | White Glove Itineraries"/>');
  head = head.replace(/<meta property="og:description" content="[^"]*"\/>/, '<meta property="og:description" content="An itinerary shared with you."/>');
  head = head.replace(/<meta property="og:url" content="[^"]*"\/>/, '<meta property="og:url" content="https://www.whitegloveitineraries.com/i"/>');
  head = head.replace(/<link rel="canonical" href="[^"]*"\/>/, '<link rel="canonical" href="https://www.whitegloveitineraries.com/i"/>');
  head = head.replace(/<meta name="twitter:title" content="[^"]*"\/>/, '<meta name="twitter:title" content="A shared itinerary | White Glove Itineraries"/>');
  head = head.replace(/<meta name="twitter:description" content="[^"]*"\/>/, '<meta name="twitter:description" content="An itinerary shared with you."/>');
  head = head.replace(/<script[\s\S]*?<\/script>/g, "");
  const badge = '<link rel="preload" as="image" href="/badges/google-play-en.svg"/>';
  const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1"/>';
  if (!head.includes(badge)) head = head.replace(viewport, viewport + badge);
  return head;
}

function chromeBeforeBody(shell: string): string | null {
  const body = shell.indexOf("<body");
  const section = shell.indexOf("<section", body);
  if (body < 0 || section < 0) return null;
  let chrome = shell.slice(body, section);
  // The planner marks Itinerary as the current page. A share link does not.
  chrome = chrome.replace(' aria-current="page"', "");
  return chrome;
}

function footerOf(shell: string): string | null {
  const a = shell.lastIndexOf("<footer");
  const b = shell.indexOf("</footer>", a);
  if (a < 0 || b < 0) return null;
  return shell.slice(a, b + 9);
}

function summaryRow(label: string, value: string): string {
  return '<div class="flex flex-wrap items-baseline gap-x-2 border-b border-[var(--gold-light)] pb-1.5"><dt class="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--gold-ink)]">' + esc(label) + '</dt><dd class="text-sm text-stone-600">' + esc(value) + "</dd></div>";
}


function shareDayLabel(date: string, lang: Lang): string {
  if (lang === "en" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const locale = lang === "he" ? "he-IL" : "es";
  return new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

function progressHtml(itin: Itinerary, lang: Lang): string {
  const progress = tripProgress({ startDate: itin.startDate, endDate: itin.endDate, today: "" });
  if (progress.phase === "no-dates" && !progress.totalDays) return "";
  const heading = lang === "es" ? "Cuenta regresiva" : lang === "he" ? "ספירה לאחור" : "Counting down";
  let headline = progress.headline;
  if (lang !== "en") {
    const m = /^(\d+) days?$/.exec(headline);
    if (m) headline = lang === "es" ? m[1] + (m[1] === "1" ? " día" : " días") : m[1] + " ימים";
  }
  let detail = progress.detail;
  if (detail && lang !== "en" && itin.startDate) {
    const start = new Date(itin.startDate + "T00:00:00Z");
    const locale = lang === "he" ? "he-IL" : "es";
    const formatted = new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(start);
    detail = lang === "es" ? "Empieza el " + formatted + "." : "מתחיל ב" + formatted + ".";
  }
  return '<div class="mt-6"><section class="rounded-2xl border p-4 shadow-[0_10px_30px_rgba(46,33,26,.06)] sm:p-6 border-[var(--gold-light)] bg-[var(--surface)]" aria-label="Where this trip stands"><div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2"><div class="min-w-0"><p class="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">' + heading + '</p><p class="mt-1 font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)] sm:text-4xl">' + esc(headline) + "</p>" + (detail ? '<p class="mt-1 text-sm leading-6 text-stone-600">' + esc(detail) + "</p>" : "") + "</div></div></section></div>";
}


async function lightCrossingsAndAssumptions(prefetched?: Array<string | null>) {
  const now = Date.now();
  if (shareCrossingsCache && now - shareCrossingsCache.at < SHARE_CROSSINGS_TTL_MS) {
    return { crossings: shareCrossingsCache.crossings, assume: shareCrossingsCache.assume };
  }
  const rows = prefetched && prefetched.length >= 4 ? [prefetched[2] ?? null, prefetched[3] ?? null] : await redisPipeline<string | null>([
    ["GET", "white-glove:border-crossings"],
    ["GET", "white-glove:planner-assumptions"],
  ]);
  let storedCrossings: StoredCrossing[] = [];
  let storedAssumptions: StoredAssumptions | null = null;
  const crossingRaw = rows?.[0];
  if (typeof crossingRaw === "string" && crossingRaw) {
    try {
      const parsed = JSON.parse(crossingRaw) as Record<string, StoredCrossing>;
      if (parsed && typeof parsed === "object") storedCrossings = Object.values(parsed);
    } catch { /* built-in */ }
  }
  const assumptionRaw = rows?.[1];
  if (typeof assumptionRaw === "string" && assumptionRaw) {
    try {
      const parsed = JSON.parse(assumptionRaw) as StoredAssumptions;
      if (parsed && typeof parsed === "object") storedAssumptions = parsed;
    } catch { /* built-in */ }
  }
  const [{ BUILT_IN_CROSSINGS }, { mergeCrossings }, { mergeAssumptions }] = await Promise.all([
    import("@/data/border-crossings"),
    import("@/lib/border-crossings"),
    import("@/lib/planner-settings"),
  ]);
  const computed = {
    crossings: mergeCrossings(BUILT_IN_CROSSINGS, storedCrossings),
    assume: mergeAssumptions(storedAssumptions),
  };
  shareCrossingsCache = { ...computed, at: now };
  return computed;
}

const shareShellCache = new Map<string, string>();

async function loadShellParts(lang: Lang, assets: AssetsLike, origin: string): Promise<ShareShellParts | null> {
  const shellName = shellKey(lang);
  const cached = shareShellPartsCache.get(shellName);
  if (cached) return cached;
  let shell = shareShellCache.get(shellName);
  if (!shell) {
    const shellRes = await assets.fetch(new Request(new URL("/_wg-front-html/" + shellName + ".bin", origin)));
    if (!shellRes.ok) return null;
    shell = await shellRes.text();
    shareShellCache.set(shellName, shell);
  }
  const before = chromeBeforeBody(shell);
  const footer = footerOf(shell);
  if (!before || !footer) return null;
  const tailStart = shell.lastIndexOf("</footer>");
  const rawTail = (tailStart >= 0 ? shell.slice(tailStart + 9) : "</body></html>").replace(/<script[\s\S]*?<\/script>/g, "");
  const [locBefore, locFooter, locTail] = lang === "en"
    ? [before, footer, rawTail]
    : await Promise.all([
        localizeShareDocument(before, lang),
        localizeShareDocument(footer, lang),
        localizeShareDocument(rawTail, lang),
      ]);
  const parts: ShareShellParts = { head: shareHead(shell), before: locBefore, footer: locFooter, tail: locTail };
  shareShellPartsCache.set(shellName, parts);
  return parts;
}

export async function renderSignedOutShareHtml(
  shareId: string,
  lang: Lang,
  assets: AssetsLike,
  origin: string,
  options?: { anonymous?: boolean },
): Promise<string | null> {
  const anonymous = Boolean(options?.anonymous);
  const now = Date.now();
  const cacheKey = shareId + ":" + lang + ":" + new Date(now).toISOString().slice(0, 10);
  const hit = shareHtmlCache.get(cacheKey);
  if (anonymous && hit && now - hit.at < SHARE_HTML_TTL_MS) return hit.html;
  const raw = await loadSignedOutShareRaw(shareId, anonymous);
  if (!raw) return null;
  if (hit && hit.rawSig === raw.rawSig) {
    if (anonymous) hit.at = now;
    return hit.html;
  }

  const loaded = parseLoadedShare(shareId, raw);
  if (!loaded) return null;
  const parts = await loadShellParts(lang, assets, origin);
  if (!parts) return null;
  const { before, footer } = parts;

  const itin = withoutTravelerContact({ ...emptyItinerary(), ...loaded.itinerary });
  const copy = SHARE_COPY[lang];
  const { crossings, assume } = await lightCrossingsAndAssumptions(raw.rows);
  const borderCost = borderCostForLegs(crossings, new Date().toISOString().slice(0, 10), assume.borderAllowanceMins);
  const days = itin.startDate && itin.endDate ? buildDays(itin, borderCost, assume) : [];
  const sharedByName = sharedDisplayName(loaded.ownerName);
  const summary: Array<{ label: string; value: string }> = [];
  summary.push({ label: copy.sharedBy, value: sharedByName });
  if (itin.startDate && itin.endDate) summary.push({ label: SUMMARY_LABELS[lang].when, value: itin.startDate + " → " + itin.endDate });
  if (days.length) summary.push({ label: SUMMARY_LABELS[lang].days, value: String(days.length) });
  const traveling = travelerSummary(itin, lang);
  if (traveling) summary.push({ label: SUMMARY_LABELS[lang].traveling, value: traveling });
  if (itin.flights.length) summary.push({ label: SUMMARY_LABELS[lang].flights, value: String(itin.flights.length) });
  if (itin.activities.length) summary.push({ label: SUMMARY_LABELS[lang].stops, value: String(itin.activities.length) });
  const keverSlugs = itin.activities.map((a) => a.keverSlug ?? "").filter(Boolean);
  const burials = keverSlugs.length ? (await import("@/lib/kever-search")).burialsForSlugs(keverSlugs) : {};

  let body = '<section class="mx-auto max-w-3xl px-5 py-10 sm:px-8"><div class="wg-card border border-[var(--gold-light)] bg-white p-6 p-6 sm:p-8"><p class="text-xs font-bold uppercase tracking-[0.2em] text-[var(--gold-ink)]">' + esc(copy.shared) + '</p><h1 class="mt-2 font-[family-name:var(--font-display)] text-2xl leading-tight text-[var(--navy)] sm:text-3xl">' + esc(itin.title || "A trip") + '</h1><dl class="mt-4 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">';
  body += summary.map((item) => summaryRow(item.label, item.value)).join("");
  body += '</dl><div class="mt-5"><div class="flex flex-wrap items-center gap-3"><a target="_blank" class="inline-flex items-center min-h-[44px] px-4 py-2.5 text-xs font-bold uppercase tracking-[0.12em] transition border border-[var(--gold)] text-[var(--navy)] hover:bg-[var(--navy)] hover:text-white" href="/i/' + esc(shareId) + '/print' + (lang === 'en' ? '' : '?lang=' + lang) + '">' + esc(copy.print) + '</a><button type="button" disabled="" class="inline-flex items-center min-h-[44px] px-4 py-2.5 text-xs font-bold uppercase tracking-[0.12em] transition border border-[var(--navy)] bg-[var(--navy)] text-white hover:border-[var(--gold)] hover:bg-[var(--gold)] disabled:opacity-60">' + esc(copy.add) + "</button></div></div></div>";
  if (days.length > 0) body += progressHtml(itin, lang);

  if (days.length === 0) {
    body += '<div class="mt-8"></div>';
  } else {
    body += '<div class="mt-6 space-y-5">';
    for (const day of days) {
      body += '<article class="wg-card border border-[var(--gold-light)] bg-white p-6 p-6"><div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--gold-light)] pb-2"><h2 class="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">' + (lang === "es" ? "Día" : lang === "he" ? "יום" : "Day") + ' <!-- -->' + (day.index + 1) + '</h2><p class="text-sm font-semibold text-stone-500">' + esc(lang === "en" ? day.label : (shareDayLabel(day.date, lang) || day.label)) + '</p></div><div class="mt-3 space-y-2 text-sm">';
      for (const f of day.flightsArriving.filter((flight) => !day.flightsDeparting.some((d) => d.id === flight.id))) {
        const text = shareFlightText(flightArrivalDate(f as ItinFlight) !== f.date ? flightArrivalDayLabel(f) : flightJourneyLabel(f), lang);
        body += '<p class="flex items-start gap-1.5 text-[var(--navy)]">' + PLANE + '<span class="whitespace-pre-line">' + esc(text) + "</span></p>";
      }
      for (const a of day.activities) {
        body += '<div class="border-t border-[var(--gold-light)] pt-2 first:border-t-0 first:pt-0">';
        if (a.distanceFromPrev !== null && a.distanceFromPrev !== undefined) {
          const km = formatKm(a.distanceFromPrev);
          if (km) body += '<p class="text-[11px] uppercase tracking-wide text-stone-400">↓ ' + esc(km) + " " + (lang === "es" ? "desde la parada anterior" : lang === "he" ? "מהעצירה הקודמת" : "from previous stop") + "</p>";
        }
        body += '<p class="text-base"><strong class="text-[var(--navy)]">' + (a.startTime ? '<bdi dir="ltr">' + esc(a.startTime) + "</bdi> · " : "") + "<bdi>" + esc(a.name) + "</bdi></strong>" + (a.yiddishName ? '<span class="text-stone-500"> · ' + esc(a.yiddishName) + "</span>" : "") + "</p>";
        if (a.address) body += '<p class="text-stone-600">' + esc(a.address) + "</p>";
        if (a.keverSlug && burials[a.keverSlug]?.length) body += '<p class="text-stone-700"><span class="font-semibold text-[var(--gold-ink)]">Buried here: </span>' + esc(burials[a.keverSlug].join(" · ")) + "</p>";
        if (a.phone) body += '<p class="flex items-center gap-1.5 text-stone-500">' + a.phone + "</p>";
        if (a.href) body += '<p><a href="' + esc(a.href) + '" class="font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-2" target="_blank" rel="noreferrer">Details →</a></p>';
        if (a.notes) body += '<p class="text-stone-500">' + esc(a.notes) + "</p>";
        body += "</div>";
      }
      for (const stay of itin.lodging.filter((stay) => stay.checkOut === day.date && stay.type !== "overnight-transit")) {
        body += '<p class="flex items-start gap-1.5 text-[var(--navy)]">' + BED + "<span>" + (lang === "es" ? "Salida · " : lang === "he" ? "יציאה · " : "Check out · ") + "<!-- -->" + esc(stay.name) + "</span></p>";
      }
      for (const f of day.flightsDeparting) {
        body += '<p class="flex items-start gap-1.5 text-[var(--navy)]">' + PLANE + '<span class="whitespace-pre-line">' + esc(shareFlightText(flightJourneyLabel(f), lang)) + "</span></p>";
      }
      const lodging = day.lodging;
      let lodgingText = lang === "es" ? "— por definir —" : lang === "he" ? "— ייקבע בהמשך —" : "— to be arranged —";
      if (lodging) {
        if (lodging.type === "overnight-transit") lodgingText = (lang === "es" ? "En tránsito nocturno: " : lang === "he" ? "לילה בדרך: " : "Overnight ") + (lodging.name || (lang === "es" ? "autobús/vuelo" : lang === "he" ? "אוטובוס/טיסה" : "bus/flight"));
        else {
          const sched = staySchedule(lodging);
          const stayName = sched.stayingTonight.replace(/^Staying tonight:\s*/, "");
          const staying = lang === "es" ? "Esta noche: " + stayName : lang === "he" ? "לינה הלילה: " + stayName : sched.stayingTonight;
          const checkIn = sched.checkInLabel === "Check-in time not provided"
            ? (lang === "es" ? "Hora de check-in no indicada" : lang === "he" ? "שעת הצ׳ק-אין לא צוינה" : sched.checkInLabel)
            : sched.checkInLabel.startsWith("Check-in ") && lang !== "en"
              ? (lang === "he" ? "צ'ק-אין " : "Check-in ") + sched.checkInLabel.slice("Check-in ".length)
              : sched.checkInLabel;
          const address = lodging.address?.trim() ?? "";
          const nameKey = stayName.trim().toLowerCase();
          let place = address;
          if (address && nameKey && address.toLowerCase() === nameKey) place = "";
          else if (address && nameKey && address.toLowerCase().startsWith(nameKey)) {
            place = address.slice(stayName.trim().length).replace(/^\s*[,—-]\s*/, "").trim();
          }
          lodgingText = staying + (place ? (lang === "en" ? " — " : " · ") + place : "") + " · " + checkIn;
        }
        if (lodging.phone) lodgingText += " · " + lodging.phone;
      }
      body += '<p class="flex items-start gap-1.5 pt-1 text-stone-600">' + BED + "<span>" + esc(lodgingText) + "</span></p>";
      body += "</div></article>";
    }
    body += "</div>";
  }

  if (itin.notes?.trim()) {
    body += '<div class="wg-card border border-[var(--gold-light)] bg-white p-6 mt-8 p-5 sm:p-6"><p class="text-xs font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">' + esc(copy.notes) + '</p><p class="mt-2 whitespace-pre-wrap text-sm leading-7 text-stone-700">' + esc(itin.notes.trim()) + "</p></div>";
  }
  body += '<div id="wg-share-comments" data-share="' + esc(shareId) + '"></div>';
  body += '<p class="mt-8 text-center text-xs text-stone-400">' + (lang === "es" ? "Los datos los dan los viajeros y se reúnen de fuentes públicas. Confirme reservas y acceso antes de viajar." : lang === "he" ? "הפרטים נמסרו על ידי הנוסעים ונאספו ממקורות ציבוריים. כדאי לאשר הזמנות וגישה לפני הנסיעה." : "Details are traveler-provided and gathered from public sources — please confirm bookings and access before you travel.") + "</p>";
  body += '<div class="mt-14"><div class="border-t border-[var(--gold-light)] pt-8"><div class="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between"><div><p class="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-[var(--gold-ink)]"><span aria-hidden="true" class="glove-mark shrink-0 h-4 w-4 "></span>' + (lang === "es" ? "Planeado con White Glove" : lang === "he" ? "תוכנן עם White Glove" : "Planned with White Glove") + '</p><p class="mt-3 font-[family-name:var(--font-display)] text-2xl leading-tight text-[var(--navy)]">White Glove Itineraries</p><p class="mt-1 text-sm font-semibold text-[var(--navy)]">whitegloveitineraries.com</p></div><div class="grid w-full gap-3 lg:w-auto lg:shrink-0 sm:grid-cols-2"><a class="inline-flex min-h-11 w-full items-center justify-center whitespace-normal border border-[var(--navy)] bg-[var(--navy)] px-5 py-3 text-center text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:border-[var(--gold)] hover:bg-[var(--gold)] lg:w-52" href="/itinerary">' + (lang === "es" ? "Planear un viaje" : lang === "he" ? "תכנון טיול" : "Plan a trip") + '</a><a class="inline-flex min-h-11 w-full items-center justify-center whitespace-normal border border-[var(--gold)] px-5 py-3 text-center text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white lg:w-52" href="/#search">' + (lang === "es" ? "Reservar viaje" : lang === "he" ? "הזמנת נסיעה" : "Book travel") + '</a></div></div></div></div></section>';

  const dir = lang === "he" ? "rtl" : "ltr";
  let tail = parts.tail;


  tail = tail.replace(/<script[\s\S]*?<\/script>/g, "");
  const payload = JSON.stringify(itin).replace(/</g, "\\u003c");
  const script = "<script>(function(){var data=document.getElementById('wg-share-trip');var trip=data?JSON.parse(data.textContent||'{}'):{};var qLang=(new URLSearchParams(location.search).get('lang')||'').slice(0,2);var lang=(qLang==='es'||qLang==='he'||qLang==='en'?qLang:(document.documentElement.lang||'en').slice(0,2));var fail={en:'Could not add it. Try again.',es:'No se pudo añadir. Inténtalo de nuevo.',he:'לא ניתן להוסיף. נסו שוב.'};var account={en:'Account',es:'Cuenta',he:'חשבון'};function showFail(add,text){var note=document.getElementById('wg-share-add-error');if(!note){note=document.createElement('p');note.id='wg-share-add-error';note.setAttribute('role','alert');note.className='mt-2 text-xs font-semibold text-red-700';add.parentNode.appendChild(note);}note.textContent=text||fail[lang]||fail.en;add.disabled=false;}var add=document.querySelector('button[disabled]');if(add){add.disabled=false;add.addEventListener('click',function(){var old=document.getElementById('wg-share-add-error');if(old)old.textContent='';fetch('/api/account/me',{cache:'no-store'}).then(function(r){return r.json().catch(function(){return null;});}).then(function(me){if(!me||!me.signedIn&&!me.email){location.href='/login?next='+encodeURIComponent(location.pathname+location.search);return;}return fetch('/api/account/trips',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'import',itinerary:trip,name:trip.title})}).then(function(r){return r.json().catch(function(){return null;}).then(function(d){if(r.ok&&d&&d.ok){location.href='/itinerary';return;}showFail(add,(d&&d.error)||fail[lang]||fail.en);});});}).catch(function(){showFail(add,fail[lang]||fail.en);});});}function markSignedIn(){var label=account[lang]||account.en;document.querySelectorAll('button[aria-label],a[aria-label]').forEach(function(el){var name=el.getAttribute('aria-label')||'';if(name==='Sign in'||name==='Iniciar sesión'||name==='התחברות'){el.setAttribute('aria-label',label);if(el.tagName==='A')el.setAttribute('href','/account');}});var walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);var node;while(node=walker.nextNode()){var text=(node.nodeValue||'').trim();if(text==='Sign in'||text==='Iniciar sesión'||text==='התחברות')node.nodeValue=label;}}fetch('/api/account/me',{cache:'no-store',credentials:'same-origin'}).then(function(r){return r.json().catch(function(){return null;});}).then(function(me){if(me&&(me.signedIn||me.email))markSignedIn();}).catch(function(){});var sign=document.querySelector('button[aria-label=\"Sign in\"]');if(sign){sign.addEventListener('click',function(){if((sign.getAttribute('aria-label')||'')!=='Sign in'){location.href='/account';return;}location.href='/login?next='+encodeURIComponent(location.pathname+location.search);});}})();</script>";
  const embed = '<script type="application/json" id="wg-share-trip">' + payload + '</script>';
  tail = tail.replace('</body>', embed + script + '<script>' + '\n(function(){\n  var mount=document.getElementById(\'wg-share-comments\');\n  if(!mount) return;\n  var share=mount.getAttribute(\'data-share\')||\'\';\n  var lang=(document.documentElement.lang||\'en\').slice(0,2);\n  var C={\n    en:{notes:\'Notes\',title:\'What people have said\',none:\'No notes on this trip yet.\',leave:\'Leave a note\',about:\'About the whole trip\',send:\'Leave the note\',sending:\'Sending…\',read:\'You can read this trip but not write on it. Ask whoever shared it if you would like to leave notes.\',done:\'Dealt with\',mark:\'Mark done\',open:\'Still open\',del:\'Delete\',gone:\'on something since removed\',ph:\'The hotel is forty minutes from the restaurant…\'},\n    es:{notes:\'Notas\',title:\'Lo que han dicho\',none:\'Todavía no hay notas en este viaje.\',leave:\'Dejar una nota\',about:\'Sobre todo el viaje\',send:\'Dejar la nota\',sending:\'Enviando…\',read:\'Puede leer este viaje pero no escribir en él.\',done:\'Resuelto\',mark:\'Marcar como hecho\',open:\'Sigue abierto\',del:\'Eliminar\',gone:\'en algo que ya se quitó\',ph:\'\'},\n    he:{notes:\'הערות\',title:\'מה אנשים כתבו\',none:\'עדיין אין הערות בטיול הזה.\',leave:\'השארת הערה\',about:\'על כל הטיול\',send:\'השארת ההערה\',sending:\'שולח…\',read:\'אפשר לקרוא את הטיול אבל לא לכתוב בו.\',done:\'טופל\',mark:\'סימון כטופל\',open:\'עדיין פתוח\',del:\'מחיקה\',gone:\'על משהו שהוסר\',ph:\'\'}\n  };\n  var t=C[lang]||C.en;\n  function esc(s){return String(s==null?\'\':s).replace(/[&<>"\']/g,function(c){return {\'&\':\'&amp;\',\'<\':\'&lt;\',\'>\':\'&gt;\',\'"\':\'&quot;\',"\'":\'&#39;\'}[c];});}\n  function locCity(s){ if(!s) return \'\'; if(lang===\'es\') return s.replace(/\\bNew York\\b/g,\'Nueva York\').replace(/\\bMilan\\b/g,\'Milán\'); if(lang===\'he\') return s.replace(/\\bNew York\\b/g,\'ניו יורק\').replace(/\\bMilan\\b/g,\'מילאנו\'); return s; }\n  function targets(trip){\n    var out=[];\n    var fp=lang===\'he\'?\'טיסה: \':lang===\'es\'?\'Vuelo \':\'Flight \';\n    var lp=lang===\'he\'?\'לינה: \':lang===\'es\'?\'Alojamiento: \':\'\';\n    var ap=lang===\'he\'?\'פעילות: \':lang===\'es\'?\'Actividad: \':\'\';\n    var ar=lang===\'he\'?\' ← \':\' → \';\n    (trip.flights||[]).forEach(function(f){ if(f&&f.id) out.push({id:f.id,label:fp+locCity(f.from||\'\')+ar+locCity(f.to||\'\')}); });\n    (trip.lodging||[]).forEach(function(l){ if(l&&l.id&&l.name) out.push({id:l.id,label:lp+l.name}); });\n    (trip.activities||[]).forEach(function(a){ if(a&&a.id&&a.name) out.push({id:a.id,label:ap+a.name}); });\n    return out;\n  }\n  function who(c){ if(c.authorName&&String(c.authorName).trim()) return String(c.authorName).trim(); var n=String(c.author||\'\').split(\'@\')[0]; return n||c.author||\'\'; }\n  var state={comments:[],canComment:false,you:\'\',owner:false,about:\'\'};\n  function draw(){\n    var data=document.getElementById(\'wg-share-trip\');\n    var trip={};\n    try{ trip=data?JSON.parse(data.textContent||\'{}\'):{}; }catch(e){}\n    var list=targets(trip);\n    var live={};\n    list.forEach(function(x){ live[x.id]=x.label; });\n    var comments=(state.comments||[]).slice().sort(function(a,b){ return String(a.createdAt).localeCompare(String(b.createdAt)); });\n    var open=comments.filter(function(c){ return !c.doneAt; }).length;\n    var summary=comments.length===0?t.none:(open===0?(lang===\'es\'?(comments.length+(comments.length===1?\' nota, resuelta.\':\' notas, todas resueltas.\')):lang===\'he\'?(comments.length+(comments.length===1?\' הערה, טופלה.\':\' הערות, כולן טופלו.\')):(comments.length+\' note\'+(comments.length===1?\'\':\'s\')+\', all dealt with.\')):(lang===\'es\'?(open+(open===1?\' nota sigue abierta.\':\' notas siguen abiertas.\')):lang===\'he\'?(open+(open===1?\' הערה עדיין פתוחה.\':\' הערות עדיין פתוחות.\')):(open+\' note\'+(open===1?\'\':\'s\')+\' still open.\')));\n    var html=\'<section class="mt-10 border border-[var(--gold-light)] bg-[#FAF8F3] p-6 sm:p-8"><p class="text-xs font-bold uppercase tracking-[0.18em] text-[var(--gold-ink)]">\'+esc(t.notes)+\'</p><h2 class="mt-2 font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">\'+esc(t.title)+\'</h2><p class="mt-2 text-sm leading-6 text-stone-600">\'+esc(summary)+\'</p>\';\n    if(comments.length){\n      html+=\'<ul class="mt-6 space-y-3">\';\n      comments.forEach(function(c){\n        var gone=c.about!==undefined&&!live[c.about];\n        html+=\'<li class="border px-4 py-3 \'+(c.doneAt?\'border-[var(--gold-light)] bg-white/60\':\'border-[var(--gold)] bg-white\')+\'"><div class="flex flex-wrap items-baseline justify-between gap-2"><p class="text-sm font-semibold text-[var(--navy)]">\'+esc(who(c));\n        if(c.about) html+=\'<span class="ml-2 text-xs font-normal text-stone-500">\'+esc(gone?t.gone:(\'on \'+(live[c.about]||\'a stop\')))+\'</span>\';\n        html+=\'</p></div><p class="mt-1.5 whitespace-pre-wrap text-sm leading-7 \'+(c.doneAt?\'text-stone-400\':\'text-stone-700\')+\'">\'+esc(c.body)+\'</p><div class="mt-2 flex flex-wrap items-center gap-3">\';\n        if(c.doneAt) html+=\'<span class="text-xs font-semibold text-emerald-700">\'+esc(t.done)+\'</span>\';\n        var mine=state.you && String(c.author||\'\').toLowerCase()===String(state.you).toLowerCase();\n        if(state.you && (state.owner || mine)) html+=\'<button type="button" data-done="\'+esc(c.id)+\'" data-next="\'+(c.doneAt?\'0\':\'1\')+\'" class="text-xs font-bold uppercase tracking-[0.1em] text-stone-500 underline">\'+esc(c.doneAt?t.open:t.mark)+\'</button>\';\n        if(mine) html+=\'<button type="button" data-del="\'+esc(c.id)+\'" class="text-xs font-bold uppercase tracking-[0.1em] text-stone-400">\'+esc(t.del)+\'</button>\';\n        html+=\'</div></li>\';\n      });\n      html+=\'</ul>\';\n    }\n    if(state.canComment){\n      html+=\'<form class="mt-6" data-comment-form><label class="block"><span class="text-[11px] font-bold uppercase tracking-[0.12em] text-stone-500">\'+esc(t.leave)+\'</span><textarea maxlength="2000" rows="6" placeholder="\'+esc(t.ph)+\'" class="mt-1.5 w-full max-w-full min-w-0 rounded-md border border-[var(--gold-light)] bg-white px-3 py-2.5 text-sm leading-6 text-[var(--navy)]" style="min-height:9.5em"></textarea></label><div class="mt-3 flex flex-wrap items-center gap-3">\';\n      if(list.length){\n        html+=\'<select aria-label="'+(lang==='he'?'על מה ההערה':lang==='es'?'Sobre qué es':'What this is about')+'" class="w-full max-w-full min-w-0 rounded-md border border-[var(--gold-light)] bg-white px-3 py-2 text-sm text-[var(--navy)]" style="max-width:100%;min-width:0;width:100%;box-sizing:border-box"><option value="">\'+esc(t.about)+\'</option>\';\n        list.forEach(function(x){ html+=\'<option value="\'+esc(x.id)+\'">\'+esc(x.label)+\'</option>\'; });\n        html+=\'</select>\';\n      }\n      html+=\'<button type="submit" class="min-h-11 rounded-md bg-[var(--navy)] px-5 text-xs font-bold uppercase tracking-[0.12em] text-white">\'+esc(t.send)+\'</button></div><p data-comment-error class="mt-3 text-sm font-semibold text-red-700"></p></form>\';\n    } else {\n      html+=\'<p class="mt-6 border-l-4 border-[var(--gold-light)] bg-white px-4 py-3 text-sm leading-6 text-stone-500">\'+esc(t.read)+\'</p>\';\n    }\n    html+=\'</section>\';\n    mount.innerHTML=html;\n    var form=mount.querySelector(\'[data-comment-form]\');\n    if(form){\n      form.addEventListener(\'submit\',function(ev){\n        ev.preventDefault();\n        var area=form.querySelector(\'textarea\');\n        var sel=form.querySelector(\'select\');\n        var body=(area&&area.value||\'\').trim();\n        if(!body) return;\n        fetch(\'/api/account/itinerary/comments?share=\'+encodeURIComponent(share),{method:\'POST\',headers:{\'Content-Type\':\'application/json\'},credentials:\'same-origin\',body:JSON.stringify({body:body,about:(sel&&sel.value)||undefined})}).then(function(r){return r.json().then(function(d){ if(!r.ok){ var err=form.querySelector(\'[data-comment-error]\'); if(err) err.textContent=(d&&d.error)||\'Could not save.\'; return;} state.comments=d.comments||[]; draw(); });});\n      });\n    }\n    mount.querySelectorAll(\'[data-done]\').forEach(function(btn){\n      btn.addEventListener(\'click\',function(){\n        fetch(\'/api/account/itinerary/comments?share=\'+encodeURIComponent(share),{method:\'PATCH\',headers:{\'Content-Type\':\'application/json\'},credentials:\'same-origin\',body:JSON.stringify({id:btn.getAttribute(\'data-done\'),done:btn.getAttribute(\'data-next\')===\'1\'})}).then(function(r){return r.json();}).then(function(d){ if(d&&d.comments){ state.comments=d.comments; draw(); } });\n      });\n    });\n    mount.querySelectorAll(\'[data-del]\').forEach(function(btn){\n      btn.addEventListener(\'click\',function(){\n        fetch(\'/api/account/itinerary/comments?share=\'+encodeURIComponent(share)+\'&id=\'+encodeURIComponent(btn.getAttribute(\'data-del\')),{method:\'DELETE\',credentials:\'same-origin\'}).then(function(r){return r.json();}).then(function(d){ if(d&&d.comments){ state.comments=d.comments; draw(); } });\n      });\n    });\n  }\n  fetch(\'/api/account/itinerary/comments?share=\'+encodeURIComponent(share),{credentials:\'same-origin\',cache:\'no-store\'}).then(function(r){ return r.ok?r.json():null; }).then(function(d){\n    if(!d) return;\n    state.comments=d.comments||[];\n    state.canComment=!!d.canComment;\n    state.you=d.you||\'\';\n    state.owner=!!d.viewerIsOwner;\n    draw();\n  }).catch(function(){});\n})();\n' + '</script></body>');
  const localizedBody = lang === "en" ? body : await localizeShareDocument(body, lang);
  const finalHtml = parts.head + before + localizedBody + footer + tail;
  if (shareHtmlCache.size >= 64) shareHtmlCache.clear();
  shareHtmlCache.set(cacheKey, { rawSig: raw.rawSig, html: finalHtml, at: now });
  return finalHtml;
}

function decodeShareText(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/**
 * The light share drops the page scripts, so the browser translator never runs.
 * Apply the same public dictionary to text and labels, for Spanish and Hebrew only.
 */
async function localizeShareDocument(html: string, lang: "es" | "he"): Promise<string> {
  const { PUBLIC_LANG_COPY, translateDynamicPublicText } = await import("@/lib/public-lang-copy");
  const dict = PUBLIC_LANG_COPY[lang] as Record<string, string>;
  const lookup = (value: string): string | undefined => {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const hit = dict[trimmed] ?? dict[trimmed.replace(/\s+/g, " ")] ?? translateDynamicPublicText(trimmed, lang) ?? undefined;
    return hit && hit !== trimmed ? hit : undefined;
  };
  const parts = html.split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>)/i);
  const out = parts.map((part, index) => {
    if (index % 2 === 1) return part;
    let next = part.replace(/>([^<]+)</g, (all, text: string) => {
      const decoded = decodeShareText(text);
      const hit = lookup(decoded);
      if (!hit) return all;
      const lead = decoded.match(/^\s*/)?.[0] ?? "";
      const tail = decoded.match(/\s*$/)?.[0] ?? "";
      return ">" + lead + esc(hit) + tail + "<";
    });
    next = next.replace(/\s(placeholder|aria-label|title)="([^"]*)"/g, (all, attr: string, value: string) => {
      const hit = lookup(decodeShareText(value));
      return hit ? " " + attr + '="' + esc(hit) + '"' : all;
    });
    return next;
  });
  return out.join("");
}

export async function serveLightShareMiss(request: Request, assets: AssetsLike | undefined): Promise<Response | null> {
  if (!assets || request.method !== "GET") return null;
  const url = new URL(request.url);
  const match = /^\/i\/([A-Za-z0-9_-]{6,128})$/.exec(url.pathname);
  if (!match) return null;
  if (match[1] === "sample") return null;
  const lang = pageLang(url.searchParams.get("lang"));
  if (url.search && url.search !== "?lang=" + lang) return null;
  const anonymous = isAnonymousShareRequest(request);
  const edgeCache = anonymous ? (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default : undefined;
  const edgeKey = edgeCache ? new Request(shareEdgeCacheKey(match[1], lang)) : null;
  if (edgeCache && edgeKey) {
    const cached = await edgeCache.match(edgeKey).catch(() => undefined);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set("cache-control", "private, no-store");
      headers.set("x-wg-fresh-html", "light-edge");
      return new Response(cached.body, { status: 200, headers });
    }
  }
  const html = await renderSignedOutShareHtml(match[1], lang, assets, url.origin, { anonymous })
    ?? await renderUnavailableShareHtml(lang, assets, url.origin);
  if (!html) return null;
  if (edgeCache && edgeKey) {
    await edgeCache.put(edgeKey, new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=30",
      },
    })).catch(() => undefined);
  }
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-wg-fresh-html": "light",
    },
  });
}

async function renderUnavailableShareHtml(lang: Lang, assets: AssetsLike, origin: string): Promise<string | null> {
  const parts = await loadShellParts(lang, assets, origin);
  if (!parts) return null;
  const copy = SHARE_COPY[lang];
  const dir = lang === "he" ? "rtl" : "ltr";
  const book = lang === "he" ? "הזמנת טיסות ומלונות" : lang === "es" ? "Reservar vuelos y hoteles" : "Book flights and hotels";
  const body = '<section class="mx-auto max-w-2xl px-5 py-20 sm:px-8" lang="' + lang + '" dir="' + dir + '"><h1 class="font-[family-name:var(--font-display)] text-4xl text-[var(--navy)]">' + esc(copy.unavailable) + '</h1><p class="mt-4 text-sm leading-7 text-stone-600">' + esc(copy.unavailableDetail) + '</p><p class="mt-6 flex flex-wrap items-center gap-3"><a href="/" class="inline-flex min-h-11 items-center border border-[var(--navy)] bg-[var(--navy)] px-5 text-xs font-bold uppercase tracking-[0.12em] text-white">' + esc(copy.back) + '</a><a href="/book" aria-label="' + esc(book) + '" class="inline-grid size-12 place-items-center rounded-full bg-[var(--navy)] text-white">✈</a></p></section>';
  const html = parts.head + parts.before + body + parts.footer + parts.tail;
  return lang === "en" ? html : await localizeShareDocument(html, lang);
}
