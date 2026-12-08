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
  const allowed = path === "/app" ? ["_rsc", "enter"] : ["_rsc"];
  for (const [key, value] of url.searchParams) if (!allowed.includes(key) || (key === "enter" && value !== "1")) return null;
  const cookie = request.headers.get("cookie") ?? "";
  if (/(^|;\s*)white_glove_/.test(cookie)) return null;
  // With personal codes on (WGI_TRAVELER_CODES=1, previews only so far) the code box
  // takes a personal code too, which the prerendered twin cannot know at build time.
  if (path === "/app") return /(^|;\s*)wg-app-path=/.test(cookie) || process.env.WGI_TRAVELER_CODES === "1" ? null : `${STATIC_VARIANT_PREFIX}/app`;
  if (path === "/") return STATIC_VARIANT_PREFIX;
  if (PLAIN_PATHS.has(path)) return `${STATIC_VARIANT_PREFIX}${path}`;
  const find = /^\/find\/([a-z-]+)$/.exec(path);
  if (find && FIND_SLUGS.has(find[1])) return `${STATIC_VARIANT_PREFIX}${path}`;
  return null;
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
  copy.headers.set("cache-control", "private, no-cache, max-age=0, must-revalidate");
  return copy;
}
