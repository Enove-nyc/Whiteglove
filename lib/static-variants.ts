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
const PLAIN_PATHS = new Set(["/", "/about", "/contact", "/privacy", "/terms", "/assistant"]);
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
  const allowed = path === "/app" ? ["_rsc", "enter", "lang"] : ["_rsc", "lang"];
  for (const [key, value] of url.searchParams) {
    if (!allowed.includes(key) || (key === "enter" && value !== "1") || (key === "lang" && !SITE_LANGS.has(value))) return null;
  }
  if (url.searchParams.getAll("lang").length > 1) return null;
  const cookie = request.headers.get("cookie") ?? "";
  if (/(^|;\s*)white_glove_/.test(cookie)) return null;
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
  if (PLAIN_PATHS.has(path)) return `${STATIC_VARIANT_PREFIX}${path}`;
  const find = /^\/find\/([a-z-]+)$/.exec(path);
  if (find && FIND_SLUGS.has(find[1])) return `${STATIC_VARIANT_PREFIX}${path}`;
  return null;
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
  const newer = url.searchParams.has("lang") || path === "/login" || (path === "/app" && process.env.WGI_TRAVELER_CODES === "1");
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
