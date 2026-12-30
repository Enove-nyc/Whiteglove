/**
 * Prerendered copies of the public pages, for visitors who are not signed in.
 *
 * WHY (AGENTS.md: the free Workers plan allows 10 ms of CPU a request, and the
 * home page, About, Contact and the Find pages were failing with error 1102).
 * Each of those pages reads the request (the brand from the Host header, the
 * query string, a cookie), and reading the request makes Next render it again
 * for every visitor. A first request on a cold Worker spent 85-130 ms loading
 * and rendering; a warm one 9-12 ms, over the cap either way. A page built
 * ahead of time costs a fraction of that.
 *
 * HOW. Next cannot prerender a page that reads the request, so each public page
 * has a twin under /static-variant that does not: the same markup, built for
 * the itineraries brand with no query string and nobody signed in. The
 * middleware sends a visitor to the twin only when that is exactly who they
 * are, and only after every lock and redirect has had its say. Everything else
 * (a query string, any of the site's cookies, the admin host, another brand)
 * goes to the page it always did.
 *
 * The visitor never sees the twin's address: the middleware rewrites, it does
 * not redirect, and it answers 404 to anybody who asks for /static-variant
 * directly.
 */

export const STATIC_VARIANT_PREFIX = "/static-variant";

/** Public paths that have a twin. "/" maps to the twin's own index. */
const PLAIN_PATHS = new Set(["/", "/about", "/contact", "/privacy", "/terms", "/assistant", "/offline", "/sample-itineraries", "/sample-itinerary", "/display"]);
/**
 * The sample itineraries (data/sample-itineraries.ts, kept in step by
 * tests/static-variants.test.ts). Their pages are built from that file alone,
 * nothing an admin edits, so a copy changes only with a new build.
 *
 * /sample-itinerary (the Lake Como week) is in PLAIN_PATHS above: its reads of
 * planner assumptions, border crossings and published pages go through
 * cachedRead (DB_CACHE_SECONDS) and admin saves call bustTag, so an edit marks
 * the tag in D1 and the Worker falls back to Next.
 */
export const SAMPLE_SLUGS = new Set([
  "three-days-in-rome",
  "four-days-in-paris",
  "four-days-in-london",
  "three-days-in-barcelona",
  "three-day-london-family-itinerary",
  "three-days-in-paris",
  "seven-days-in-italy",
  "five-days-in-switzerland",
]);
/** The pages Next itself built once for good and sends with a year's shared caching. */
const SHARED_CACHE_PATHS = new Set(["/offline", "/sample-itineraries"]);
const SHARED_CACHE_CONTROL = "s-maxage=31536000, stale-while-revalidate=2592000";
/** The four Find pages (app/find/[slug]/page.tsx). */
const FIND_SLUGS = new Set(["flights", "hotels", "car-rentals", "things-to-do"]);

type RequestLike = {
  method: string;
  headers: { get(name: string): string | null };
  url: string;
};

const SITE_LANGS = new Set(["en", "he", "es"]);

/** The four sign-in twins: Google offered (g1) or not, a phone sign-up offered (s1) or not. */
export const LOGIN_VARIANTS = ["g0-s0", "g0-s1", "g1-s0", "g1-s1"] as const;
export type LoginVariant = (typeof LOGIN_VARIANTS)[number];

/**
 * Which sign-in twin this deployment shows. The same tests app/login/page.tsx
 * makes: googleConfig (lib/google-signin.ts) and smsConfigured (lib/sms.ts),
 * restated here so the middleware does not bundle the SMS sender.
 */
export function loginVariant(env: Record<string, string | undefined> = process.env): LoginVariant {
  const google = Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
  const sms = Boolean(env.TWILIO_ACCOUNT_SID?.trim() && env.TWILIO_AUTH_TOKEN?.trim() && (env.TWILIO_FROM_NUMBER?.trim() || env.TWILIO_MESSAGING_SERVICE_SID?.trim()));
  return `g${google ? 1 : 0}-s${sms ? 1 : 0}` as LoginVariant;
}

/** Is this address the twin itself, which only the middleware may send somebody to? */
export function isStaticVariantPath(pathname: string): boolean {
  return pathname === STATIC_VARIANT_PREFIX || pathname.startsWith(`${STATIC_VARIANT_PREFIX}/`);
}

/**
 * The twin's path for this request, or null when it must be served by the page
 * itself. `_rsc` is the only query string allowed: it is how the browser asks
 * for a page's data when somebody follows a link, and carries nothing about the
 * visitor.
 */
export function staticVariantFor(request: RequestLike): string | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  // /app's own ?enter=1 only means "do not jump to the remembered trip", and
  // with no remembered trip (checked below) it changes nothing on the page.
  // ?lang=he|es|en only changes words the page sets once it is running in the
  // browser (the Play badge and the problem link, components/GooglePlayBadge.tsx):
  // the server renders these pages in English either way, so it is the same page.
  const allowed = path === "/app" ? ["_rsc", "enter", "lang"] : path === "/privacy" ? ["_rsc", "lang", "app"] : ["_rsc", "lang"];
  // Campaign tags and the cold-load cache-buster do not change the HTML.
  // Other unknown query keys still go to the page, as the existing tests require.
  const ignorable = (key: string) => key === "cold";
  for (const [key, value] of url.searchParams) {
    if (!allowed.includes(key) && ignorable(key)) continue;
    if (!allowed.includes(key) || (key === "enter" && value !== "1") || (key === "lang" && !SITE_LANGS.has(value))) return null;
  }
  if (url.searchParams.getAll("lang").length > 1) return null;
  const cookie = request.headers.get("cookie") ?? "";
  if (/(^|;\s*)white_glove_/.test(cookie)) return null;
  // A request carrying Authorization is never answered from a prerendered copy.
  if (request.headers.get("authorization")) return null;
  // With personal codes on (WGI_TRAVELER_CODES=1) the code box takes a personal
  // code too: that Welcome screen has its own twin, chosen here at request time.
  if (path === "/app") {
    if (/(^|;\s*)wg-app-path=/.test(cookie)) return null;
    return process.env.WGI_TRAVELER_CODES === "1" ? `${STATIC_VARIANT_PREFIX}/app-codes` : `${STATIC_VARIANT_PREFIX}/app`;
  }
  // The sign-in page, with nothing in the address that is the visitor's own
  // (no ?next=, no Google answer). Whether it offers Google and a phone number
  // depends on this deployment's settings, so there is one twin for each.
  if (path === "/login") return `${STATIC_VARIANT_PREFIX}/login/${loginVariant()}`;
  if (path === "/") return STATIC_VARIANT_PREFIX;
  // /privacy?app=1 (en, es, he) is the in-app version (app header, no navbar or footer).
  // Signed out, each language has its own prerendered copy.
  if (path === "/privacy" && url.searchParams.has("app")) {
    if (url.searchParams.get("app") !== "1" || url.searchParams.getAll("app").length > 1) return null;
    const lang = url.searchParams.get("lang");
    if (lang === "es" || lang === "he") return STATIC_VARIANT_PREFIX + "/privacy/app/" + lang;
    return STATIC_VARIANT_PREFIX + "/privacy/app";
  }

  // /privacy in Spanish or Hebrew: signed out, each has its own prerendered copy
  // (app/static-variant/privacy/[lang]), like /delete-account.
  if (path === "/privacy" && (url.searchParams.get("lang") === "es" || url.searchParams.get("lang") === "he")) {
    return STATIC_VARIANT_PREFIX + "/privacy/" + url.searchParams.get("lang");
  }
  // /delete-account is rendered per request (it checks who is signed in). Signed
  // out, English, Spanish and Hebrew each have a prerendered copy.
  if (path === "/delete-account") {
    const lang = url.searchParams.get("lang");
    return lang === "es" || lang === "he" ? STATIC_VARIANT_PREFIX + "/delete-account/" + lang : STATIC_VARIANT_PREFIX + "/delete-account";
  }
  // The Lake Como sample is rendered in the requested language on the server.
  // Its prerendered twin is English only, so Spanish and Hebrew must not use it.
  if (path === "/sample-itinerary" && (url.searchParams.get("lang") === "es" || url.searchParams.get("lang") === "he")) return null;
  if (PLAIN_PATHS.has(path)) return `${STATIC_VARIANT_PREFIX}${path}`;
  const find = /^\/find\/([a-z-]+)$/.exec(path);
  if (find && FIND_SLUGS.has(find[1])) return `${STATIC_VARIANT_PREFIX}${path}`;
  const sample = /^\/sample-itineraries\/([a-z0-9-]+)$/.exec(path);
  if (sample && SAMPLE_SLUGS.has(sample[1])) return `${STATIC_VARIANT_PREFIX}${path}`;
  // /join: the invitation or the personal code is in the address's #fragment,
  // which the server never sees; whether a code is accepted there is this
  // deployment's setting (WGI_TRAVELER_CODES), so there is one twin for each.
  if (path === "/join") return process.env.WGI_TRAVELER_CODES === "1" ? `${STATIC_VARIANT_PREFIX}/join-codes` : `${STATIC_VARIANT_PREFIX}/join`;
  return null;
}

/**
 * The door the prerendered "Who are you?" copies are built with
 * (app/static-variant/who/[lang]); the Worker replaces it with the real one.
 * Letters only, so it reads the same in the HTML and in the router data.
 */
export const WHO_DOOR_PLACEHOLDER = "wgWhoDoorPlaceholderQx";

const WHO_PATH = /^\/(?:t|i)\/([A-Za-z0-9_-]{6,128})\/who$/;

/**
 * /t/<door>/who and /i/<share>/who for a visitor the page would show exactly
 * the same thing to: no cookie of ours, personal codes on (the page is a 404
 * otherwise), and nothing in the address but one ?lang=en|es|he, which picks
 * the copy's language as the page does (lib/who-copy.ts, whoLang). The door is
 * only written into the page: who it belongs to, and every code check, are
 * still the APIs' work on the server. Not used by the middleware: Next renders
 * the page itself for everybody else.
 */
export function whoTemplateFor(request: RequestLike): { route: string; door: string } | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const door = WHO_PATH.exec(path)?.[1];
  if (!door || door === WHO_DOOR_PLACEHOLDER) return null;
  if (process.env.WGI_TRAVELER_CODES !== "1") return null;
  for (const [key, value] of url.searchParams) {
    if (key !== "lang" || !SITE_LANGS.has(value)) return null;
  }
  if (url.searchParams.getAll("lang").length > 1) return null;
  // Cookies of ours do not change this page: the door page and its layout read
  // no cookie (the traveler list is loaded by the APIs in the browser), so a
  // signed-in visitor or a personal-code holder gets the same prerendered copy
  // instead of a Next render (warm 17-100 ms of CPU before).
  const lang = url.searchParams.get("lang");
  return { route: `${STATIC_VARIANT_PREFIX}/who/${lang === "es" || lang === "he" ? lang : "en"}`, door };
}

/**
 * What a twin's answer tells the browser about keeping it. The pages that had a
 * twin first (the home page, About, Contact, Privacy, Terms, Assistant, Find,
 * and the codes-off /app) have always said this. The ones served from a twin
 * since the free plan's second phase — the sign-in page, the codes-on /app and
 * any page with ?lang= — were rendered per request before, and Next said
 * "no-store" too; they keep saying it, so a browser keeps them no differently.
 */
export function twinCacheControl(request: RequestLike): string {
  let url: URL;
  try { url = new URL(request.url); } catch { return "private, no-cache, no-store, max-age=0, must-revalidate"; }
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  // /offline and /sample-itineraries were built once for good by Next, which
  // sent them with a year's shared caching, ?lang= or not; they keep that.
  if (SHARED_CACHE_PATHS.has(path)) return SHARED_CACHE_CONTROL;
  const newer = url.searchParams.has("lang") || url.searchParams.has("app") || path === "/delete-account" || path === "/login" || path === "/join" || path === "/sample-itinerary" || path.startsWith("/sample-itineraries/") || (path === "/app" && process.env.WGI_TRAVELER_CODES === "1");
  return newer ? "private, no-cache, no-store, max-age=0, must-revalidate" : "private, no-cache, max-age=0, must-revalidate";
}

/**
 * A prerendered page tells shared caches to keep it for a year. These pages never
 * said that (they were built per request, "private, no-store"), and a cache that
 * keys on the address alone would hand the public copy to somebody signed in. So
 * the answer for a page that has a twin goes out as it always did: nothing to keep.
 */
export function keepNothingInSharedCaches(request: RequestLike, response: Response): Response {
  if (response.status !== 200 || staticVariantFor(request) === null) return response;
  const copy = new Response(response.body, response);
  copy.headers.set("cache-control", twinCacheControl(request));
  return copy;
}
