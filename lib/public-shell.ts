/**
 * Build-time HTML shells for signed-out /itinerary, /follow-flight and
 * /show-card (default, es, he). Served on a fresh-HTML miss so Next does not
 * render those pages. Itinerary shells are captured without the store, so the
 * Travel essentials block is filled in from one batched store read, using the
 * same markup the React component renders.
 */
import { redisPipeline } from "./account-core";
import { defaultTravelEssentials, mergeTravelEssentials, landingUrlProblem, type EssentialServiceId, type TravelEssentialsSettings } from "./travel-essentials";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeFlight(value: string): string {
  return JSON.stringify(value).slice(1, -1).replace(/</g, "\\u003c");
}

type Card = { id: string; offer: number; icon: string; name: string; blurb: string; cta: string; href: string };

const LANDING: Array<{ id: EssentialServiceId; icon: string; name: string; blurb: string; cta: string; product: string }> = [
  { id: "insurance", icon: "◇", name: "Protect Your Trip", blurb: "Travel insurance from our partner. Terms and cover are set by the provider.", cta: "Compare travel insurance", product: "insurance" },
  { id: "esim", icon: "▣", name: "Get an International eSIM", blurb: "Mobile data for when you land, without swapping your physical SIM.", cta: "Get an eSIM", product: "esim" },
  { id: "transfer", icon: "▸", name: "Arrange Airport Transfer", blurb: "Book a ride from the airport to your first stop so arrival is one less thing to arrange on the day.", cta: "Arrange a transfer", product: "transfer" },
  { id: "activity", icon: "◎", name: "Find Tours and Activities", blurb: "Tickets and guided visits for the places already on your list.", cta: "Find tours and activities", product: "activity" },
  { id: "programme", icon: "✦", name: "Seasonal kosher programmes", blurb: "Pesach, Sukkos and summer programmes when a kitchen is set up for the season. Dates and supervision are set by the operator.", cta: "See seasonal programmes", product: "programme" },
];

const COPY = {
  en: { title: "Travel essentials for this trip", intro: "Flights, places to stay, car hire and add-ons through our booking partners." },
  es: { title: "Esenciales de viaje para este viaje", intro: "Vuelos, alojamiento, autos y extras con nuestros socios de reserva." },
  he: { title: "ציוד ושירותים לטיול הזה", intro: "טיסות, מקומות לינה, רכבים ותוספות דרך שותפי ההזמנה שלנו." },
} as const;

function langOf(search: string): "en" | "es" | "he" {
  if (search === "?lang=es") return "es";
  if (search === "?lang=he") return "he";
  return "en";
}

function landingCards(settings: TravelEssentialsSettings): Card[] | null {
  if (!settings.sectionEnabled) return [];
  const rows = LANDING.map((def, index) => ({ def, cfg: settings.services[def.id], index }));
  rows.sort((a, b) => (a.cfg?.order ?? a.index) - (b.cfg?.order ?? b.index) || a.def.name.localeCompare(b.def.name));
  const cards: Card[] = [];
  for (const { def, cfg } of rows) {
    if (!cfg) continue;
    const pages = cfg.pageTypes?.length ? cfg.pageTypes : [];
    if (pages.length && !pages.includes("itinerary")) continue;
    const offers: Array<{ label: string; url: string; cta: string; blurb: string; offer: number }> = [];
    if (cfg.enabled && landingUrlProblem(cfg.url) === null) offers.push({ label: cfg.label ?? "", url: cfg.url, cta: cfg.cta, blurb: cfg.blurb, offer: 0 });
    (cfg.extra ?? []).forEach((row, index) => {
      if (!row.enabled || landingUrlProblem(row.url) !== null || !row.label.trim()) return;
      offers.push({ label: row.label, url: row.url, cta: row.cta, blurb: row.blurb, offer: index + 1 });
    });
    for (const offer of offers) {
      const placement = `itinerary-essentials-${def.id}`;
      const href = `/go?product=${def.product}&page=%2Fitinerary&placement=${placement}${offer.offer > 0 ? `-${offer.offer}` : ""}&campaign=essentials_${def.id}`;
      cards.push({
        id: def.id,
        offer: offer.offer,
        icon: def.icon,
        name: offer.label.trim() || def.name,
        blurb: offer.blurb.trim() || def.blurb,
        cta: offer.cta.trim() || def.cta,
        href,
      });
    }
  }
  return cards;
}

function searchMightShow(settings: TravelEssentialsSettings, travelpayouts: unknown, stay22: unknown): boolean {
  for (const id of ["car", "flight", "hotel"] as const) {
    const cfg = settings.services[id];
    if (!cfg?.enabled) continue;
    const pages = cfg.pageTypes ?? [];
    if (pages.length && !pages.includes("itinerary")) continue;
    if (travelpayouts || stay22) return true;
  }
  return false;
}

export function essentialsHtml(cards: Card[], lang: "en" | "es" | "he"): string {
  const copy = COPY[lang];
  const items = cards.map((card) => `<li><a href="${escapeHtml(card.href)}" target="_blank" rel="sponsored noopener noreferrer" class="flex h-full flex-col justify-between border-t border-[var(--gold-light)] bg-transparent pt-5 transition hover:border-[var(--gold)]"><div><p class="text-lg leading-none text-[var(--gold-ink)]" aria-hidden="true">${card.icon}</p><h3 class="mt-3 font-[family-name:var(--font-display)] text-xl leading-tight text-[var(--navy)]">${escapeHtml(card.name)}</h3><p class="mt-2 text-sm leading-6 text-stone-600">${escapeHtml(card.blurb)}</p></div><span class="mt-5 inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.12em] text-[var(--gold-ink)]">${escapeHtml(card.cta)}<span class="sr-only"> — opens in a new tab</span></span></a></li>`).join("");
  return `<section class="border-t border-[var(--gold-light)] bg-[#FAF8F3] px-5 py-14 sm:px-8 sm:py-16" aria-labelledby="travel-essentials-heading" data-travel-essentials="itinerary"><div class="mx-auto max-w-6xl"><h2 id="travel-essentials-heading" class="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">${escapeHtml(copy.title)}</h2><p class="mt-2 max-w-2xl text-sm leading-6 text-stone-600">${escapeHtml(copy.intro)}</p><ul class="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">${items}</ul></div></section>`;
}

function flightCard(card: Card, sr: string): string {
  const href = card.href;
  return `["$","li","${card.id}-${card.offer}",{"children":["$","a",null,{"href":"${href}","target":"_blank","rel":"sponsored noopener noreferrer","className":"flex h-full flex-col justify-between border-t border-[var(--gold-light)] bg-transparent pt-5 transition hover:border-[var(--gold)]","children":[["$","div",null,{"children":[["$","p",null,{"className":"text-lg leading-none text-[var(--gold-ink)]","aria-hidden":"true","children":"${card.icon}"}],["$","h3",null,{"className":"mt-3 font-[family-name:var(--font-display)] text-xl leading-tight text-[var(--navy)]","children":"${escapeFlight(card.name)}"}],["$","p",null,{"className":"mt-2 text-sm leading-6 text-stone-600","children":"${escapeFlight(card.blurb)}"}]]}],["$","span",null,{"className":"mt-5 inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.12em] text-[var(--gold-ink)]","children":["${escapeFlight(card.cta)}",${sr}]}]]}]}]`;
}

export function essentialsFlight(cards: Card[], lang: "en" | "es" | "he", id: string, srId = ""): string {
  const copy = COPY[lang];
  const sr = cards.length > 1 ? `"$L${srId}"` : `["$","span",null,{"className":"sr-only","children":" — opens in a new tab"}]`;
  const inline = `["$","span",null,{"className":"sr-only","children":" — opens in a new tab"}]`;
  const items = cards.map((card, index) => flightCard(card, cards.length >= 3 && index >= 2 ? sr : inline)).join(",");
  return `${id}:["$","section",null,{"className":"border-t border-[var(--gold-light)] bg-[#FAF8F3] px-5 py-14 sm:px-8 sm:py-16","aria-labelledby":"travel-essentials-heading","data-travel-essentials":"itinerary","children":["$","div",null,{"className":"mx-auto max-w-6xl","children":[["$","h2",null,{"id":"travel-essentials-heading","className":"font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]","children":"${escapeFlight(copy.title)}"}],["$","p",null,{"className":"mt-2 max-w-2xl text-sm leading-6 text-stone-600","children":"${escapeFlight(copy.intro)}"}],["$","ul",null,{"className":"mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3","children":[${items}]}]]}]}]`;
}

export function injectEssentials(html: string, cards: Card[], lang: "en" | "es" | "he"): string | null {
  if (cards.length === 0) return html;
  const marker = "<footer id=\"contact\"";
  const at = html.indexOf(marker);
  if (at < 0 || html.includes("data-travel-essentials")) return html.includes("data-travel-essentials") ? html : null;
  let out = html.slice(0, at) + essentialsHtml(cards, lang) + html.slice(at);
  const slot = /\\n(\d+):null\\n/.exec(out) || /\n(\d+):null\n/.exec(out);
  // The flight payload stores the missing essentials slot as `<id>:null`.
  const pair = /\\"\$L([0-9a-f]+)\\",\\"\$L([0-9a-f]+)\\"/.exec(out);
  const id = pair ? pair[1] : "";
  const nullSlot = id ? new RegExp("(?:\\\\n|\\n)" + id + ":null(?:\\\\n|\\n)").exec(out) : null;
  if (!nullSlot || !id) return null;
  const ids = [...out.matchAll(/(?:\\n|\n)([0-9a-f]+):/g)].map((m) => parseInt(m[1], 16));
  const srId = (Math.max(0, ...ids) + 1).toString(16);
  let flight = essentialsFlight(cards, lang, id, srId).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/&/g, "\\u0026");
  const replaced = out.replace(nullSlot[0], nullSlot[0].replace(`${id}:null`, flight));
  if (replaced === out) return null;
  if (cards.length > 1) {
    const close = replaced.lastIndexOf('\"])</script>');
    if (close < 0) return null;
    const before = replaced.slice(0, close);
    const sep = before.endsWith("\\n") ? "" : "\\n";
    const extra = `${sep}${srId}:[\\"$\\",\\"span\\",null,{\\"className\\":\\"sr-only\\",\\"children\\":\\" — opens in a new tab\\"}]\\n`;
    return before + extra + replaced.slice(close);
  }
  return replaced;
}

export { readShell, readShellHeaders } from "./shell-assets";

function storedChangesMarkup(raw: unknown): boolean {
  if (raw === null || raw === undefined || raw === "") return false;
  if (typeof raw !== "string") return true;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return true;
    return Object.keys(parsed).length > 0;
  } catch {
    return true;
  }
}


function storedMatchesShell(html: string, raw: unknown, kind: "crossings" | "assume"): boolean {
  if (typeof raw !== "string" || !raw) return false;
  let stored: unknown;
  try { stored = JSON.parse(raw); } catch { return false; }
  if (!stored || typeof stored !== "object") return false;
  if (kind === "crossings") {
    const rows = Array.isArray(stored) ? stored : Object.values(stored as Record<string, unknown>);
    for (const row of rows) {
      if (!row || typeof row !== "object") return false;
      const item = row as Record<string, unknown>;
      for (const key of ["state", "wait", "waitMinutes", "checkedAt", "hidden", "name", "towns", "road", "coaches", "note", "countries"]) {
        if (item[key] !== undefined && item[key] !== null && item[key] !== "") return false;
      }
    }
    return true;
  }
  const marker = '\\"assume\\":';
  const at = html.indexOf('\\"assume\\":');
  if (at < 0) return false;
  const start = html.indexOf("{", at);
  if (start < 0) return false;
  let depth = 0;
  let end = -1;
  for (let i = start; i < html.length; i++) {
    if (html[i] === "{") depth++;
    else if (html[i] === "}") {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) return false;
  let shellAssume: Record<string, unknown>;
  try { shellAssume = JSON.parse(html.slice(start, end + 1).replace(/\\"/g, '"')); } catch { return false; }
  for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
    if (shellAssume[key] !== value) return false;
  }
  return true;
}

export async function fillShell(html: string, path: string, search: string, day = new Date().toISOString().slice(0, 10)): Promise<string | null> {
  if (path !== "/itinerary") return html;
  const badgePreload = '<link rel="preload" as="image" href="/badges/google-play-en.svg"/>';
  if (!html.includes(badgePreload)) {
    html = html.replace('<meta name="viewport" content="width=device-width, initial-scale=1"/>', '<meta name="viewport" content="width=device-width, initial-scale=1"/>' + badgePreload);
  }
  html = html.replace(/"today":"\d{4}-\d{2}-\d{2}"/, `"today":"${day}"`).replace(/\\"today\\":\\"\d{4}-\d{2}-\d{2}\\"/, `\\"today\\":\\"${day}\\"`);
  const rows = await redisPipeline<string | null>([
    ["GET", "white-glove:travel-essentials"],
    ["GET", "white-glove:travelpayouts"],
    ["GET", "white-glove:stay22"],
    ["GET", "white-glove:border-crossings"],
    ["GET", "white-glove:planner-assumptions"],
  ]);
  if (!rows) return null;
  // Stored border checks and planner figures only force a Next render when
  // they change the crossings or assumptions already written into the shell.
  // A stored object that leaves that markup alone used to abandon the shell,
  // and production then paid a full Next render on every itinerary miss.
  if (storedChangesMarkup(rows[3]) && !storedMatchesShell(html, rows[3], "crossings")) return null;
  if (storedChangesMarkup(rows[4]) && !storedMatchesShell(html, rows[4], "assume")) return null;
  let settings = defaultTravelEssentials();
  if (typeof rows[0] === "string" && rows[0]) {
    try { settings = mergeTravelEssentials(JSON.parse(rows[0])); } catch { settings = defaultTravelEssentials(); }
  }
  // Flight, hotel and car searches are not rendered on signed-out /itinerary:
  // those links need a destination, dates or route, which this page does not
  // have. A stored Travelpayouts or Stay22 record therefore does not change
  // the shell, and must not send the miss through Next.
  const cards = landingCards(settings);
  if (!cards) return null;
  return injectEssentials(html, cards, langOf(search));
}
