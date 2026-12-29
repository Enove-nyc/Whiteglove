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
import { BUILT_IN_CROSSINGS } from "@/data/border-crossings";
import { mergeCrossings, type StoredCrossing } from "@/lib/border-crossings";
import { borderCostForLegs } from "@/lib/border-legs";
import { mergeAssumptions, type StoredAssumptions } from "@/lib/planner-settings";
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

async function loadSignedOutShare(shareId: string): Promise<{ itinerary: Itinerary; ownerName?: string; rows?: Array<string | null> } | null> {
  const first = await redisPipeline<string | null>([
    ["GET", shareKey(shareId)],
    ["GET", "white-glove:share-expiry:" + shareId],
  ]);
  const share = parseStored<{ ownerEmail: string; kind?: string }>(first?.[0]);
  const ownerEmail = share?.ownerEmail;
  if (!ownerEmail) return null;
  if (share?.kind === "self") return null;
  const expiryStored = parseStored<{ until?: string }>(first?.[1]);
  const expiry = expiryStored?.until && /^\d{4}-\d{2}-\d{2}$/.test(expiryStored.until) ? expiryStored.until : null;
  if (shareExpiryPassed(expiry)) return null;
  const owner = normalizeId(ownerEmail);
  const second = await redisPipeline<string | null>([
    ["GET", "white-glove:account-data:" + owner],
    ["GET", "white-glove:account:" + owner],
    ["GET", "white-glove:border-crossings"],
    ["GET", "white-glove:planner-assumptions"],
  ]);
  const data = parseStored<import("@/lib/account-store").AccountData>(second?.[0]) ?? { route: [], favorites: [] };
  const record = parseStored<{ name?: string }>(second?.[1]);
  const trip = withTrips(data).trips.find((t) => t.shareId === shareId);
  const itinerary = trip?.travelerPublication?.itinerary ?? trip?.itinerary ?? data.itinerary;
  if (!itinerary) return null;
  const marked = markOrganizerTraveler(itinerary, ownerEmail);
  const redacted = travelerAttachments(redactForTraveler(marked, "", { individual: true }));
  return { itinerary: redacted, ownerName: record?.name, rows: second ?? undefined };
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
  return '<div class="mt-6"><section class="rounded-2xl border p-4 shadow-[0_10px_30px_rgba(21,32,74,.06)] sm:p-6 border-[var(--gold-light)] bg-[var(--surface)]" aria-label="Where this trip stands"><div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2"><div class="min-w-0"><p class="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--gold-ink)]">' + heading + '</p><p class="mt-1 font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)] sm:text-4xl">' + esc(headline) + "</p>" + (detail ? '<p class="mt-1 text-sm leading-6 text-stone-600">' + esc(detail) + "</p>" : "") + "</div></div></section></div>";
}


async function lightCrossingsAndAssumptions(prefetched?: Array<string | null>) {
  const rows = prefetched ? [prefetched[2] ?? null, prefetched[3] ?? null] : await redisPipeline<string | null>([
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
  return {
    crossings: mergeCrossings(BUILT_IN_CROSSINGS, storedCrossings),
    assume: mergeAssumptions(storedAssumptions),
  };
}

const shareShellCache = new Map<string, string>();

export async function renderSignedOutShareHtml(shareId: string, lang: Lang, assets: AssetsLike, origin: string): Promise<string | null> {
  const loaded = await loadSignedOutShare(shareId);
  if (!loaded) return null;
  const shellName = shellKey(lang);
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

  const itin = withoutTravelerContact({ ...emptyItinerary(), ...loaded.itinerary });
  const copy = SHARE_COPY[lang];
  const { crossings, assume } = await lightCrossingsAndAssumptions(loaded.rows);
  const borderCost = borderCostForLegs(crossings, new Date().toISOString().slice(0, 10), assume.borderAllowanceMins);
  const days = itin.startDate && itin.endDate ? buildDays(itin, borderCost, assume) : [];
  const sharedByName = sharedDisplayName(loaded.ownerName);
  const summary: Array<{ label: string; value: string }> = [];
  summary.push({ label: copy.sharedBy, value: sharedByName });
  if (itin.startDate && itin.endDate) summary.push({ label: SUMMARY_LABELS[lang].when, value: itin.startDate + " → " + itin.endDate });
  if (days.length) summary.push({ label: SUMMARY_LABELS[lang].days, value: String(days.length) });
  const traveling = travelerSummary(itin);
  if (traveling) {
    const joined = lang === "es" ? traveling.replace(/ and /g, " y ") : lang === "he" ? traveling.replace(/ and /g, " ו") : traveling;
    summary.push({ label: SUMMARY_LABELS[lang].traveling, value: joined });
  }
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
        if (lodging.type === "overnight-transit") lodgingText = "Overnight " + (lodging.name || "bus/flight");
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
          lodgingText = staying + (place ? " — " + place : "") + " · " + checkIn;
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
  body += '<p class="mt-8 text-center text-xs text-stone-400">' + (lang === "es" ? "Los datos los dan los viajeros y se reúnen de fuentes públicas. Confirme reservas y acceso antes de viajar." : lang === "he" ? "הפרטים נמסרו על ידי הנוסעים ונאספו ממקורות ציבוריים. כדאי לאשר הזמנות וגישה לפני הנסיעה." : "Details are traveler-provided and gathered from public sources — please confirm bookings and access before you travel.") + "</p>";
  body += '<div class="mt-14"><div class="border-t border-[var(--gold-light)] pt-8"><div class="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between"><div><p class="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-[var(--gold-ink)]"><span aria-hidden="true" class="glove-mark shrink-0 h-4 w-4 "></span>' + (lang === "es" ? "Planeado con White Glove" : lang === "he" ? "תוכנן עם White Glove" : "Planned with White Glove") + '</p><p class="mt-3 font-[family-name:var(--font-display)] text-2xl leading-tight text-[var(--navy)]">White Glove Itineraries</p><p class="mt-1 text-sm font-semibold text-[var(--navy)]">whitegloveitineraries.com</p></div><div class="grid w-full gap-3 lg:w-auto lg:shrink-0 sm:grid-cols-2"><a class="inline-flex min-h-11 w-full items-center justify-center whitespace-normal border border-[var(--navy)] bg-[var(--navy)] px-5 py-3 text-center text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:border-[var(--gold)] hover:bg-[var(--gold)] lg:w-52" href="/itinerary">' + (lang === "es" ? "Planear un viaje" : lang === "he" ? "תכנון טיול" : "Plan a trip") + '</a><a class="inline-flex min-h-11 w-full items-center justify-center whitespace-normal border border-[var(--gold)] px-5 py-3 text-center text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)] transition hover:bg-[var(--navy)] hover:text-white lg:w-52" href="/#search">' + (lang === "es" ? "Reservar viaje" : lang === "he" ? "הזמנת נסיעה" : "Book travel") + '</a></div></div></div></div></section>';

  const dir = lang === "he" ? "rtl" : "ltr";
  const tailStart = shell.lastIndexOf("</footer>");
  let tail = tailStart >= 0 ? shell.slice(tailStart + 9) : "</body></html>";
  // Drop the planner flight payload and its scripts. The visible dialogs stay.
  tail = tail.replace(/<script[\s\S]*?<\/script>/g, "");
  const payload = JSON.stringify(itin).replace(/</g, "\\u003c");
  const script = "<script>(function(){var data=document.getElementById('wg-share-trip');var trip=data?JSON.parse(data.textContent||'{}'):{};var add=document.querySelector('button[disabled]');if(add){add.disabled=false;add.addEventListener('click',function(){fetch('/api/account/me',{cache:'no-store'}).then(function(r){return r.json().catch(function(){return null;});}).then(function(me){if(!me||!me.signedIn&&!me.email){location.href='/login?next='+encodeURIComponent(location.pathname+location.search);return;}return fetch('/api/account/trips',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'import',itinerary:trip,name:trip.title})}).then(function(r){return r.json().then(function(d){if(r.ok&&d&&d.ok)location.href='/itinerary';});});}).catch(function(){});});}var sign=document.querySelector('button[aria-label=\"Sign in\"]');if(sign){sign.addEventListener('click',function(){location.href='/login?next='+encodeURIComponent(location.pathname+location.search);});}})();</script>";
  const embed = '<script type="application/json" id="wg-share-trip">' + payload + '</script>';
  tail = tail.replace('</body>', embed + script + '</body>');
  const html = shareHead(shell) + before + body + footer + tail;
  return lang === "en" ? html : localizeShareDocument(html, lang);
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
  const cookie = request.headers.get("cookie") ?? "";
  if (/(?:^|;\s*)white_glove_account=/.test(cookie)) return null;
  const html = await renderSignedOutShareHtml(match[1], lang, assets, url.origin);
  if (!html) return null;
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-wg-fresh-html": "light",
    },
  });
}
