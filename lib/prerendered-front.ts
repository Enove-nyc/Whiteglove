/**
 * The prerendered public pages, answered by the Worker straight from Workers
 * Static Assets, without loading Next (free plan: 10 ms of CPU a request).
 *
 * WHY. The site's prerendered twins (lib/static-variants.ts) were already built
 * ahead of time, but every request for one still started the Next server and
 * its middleware to find that out: about 200-300 ms of CPU on a Worker that had
 * not run for a while (each isolate pays it on its first request, and at our
 * traffic most requests are an isolate's first), and 6-40 ms on a warm one.
 * The build now copies each twin's HTML and its router prefetch files into the
 * static assets (scripts/prerendered-assets.ts, under PRERENDERED_ASSET_PREFIX),
 * and this file answers those requests with one asset read: a few ms of CPU.
 *
 * WHY NOT LET CLOUDFLARE SERVE THEM WITH NO WORKER AT ALL. A static asset is
 * matched on the path alone. These pages are not the same for every request to
 * that path: the bare domain must still be sent to www, the booking and app
 * hosts answer differently, a signed-in visitor on the home page goes to their
 * trips, /privacy?app=1 is the in-app version, the Android app is sent from "/"
 * to /app, a locked site must stay locked. So the Worker still decides, using
 * the middleware's own rules, and only the answer comes from the assets.
 *
 * WHO GETS ONE. Exactly the visitors the middleware gives a twin to (same
 * function, staticVariantFor), on the public www host (or a workers.dev
 * preview), after the same checks the middleware makes before it rewrites:
 * the Android app on "/", a request for Markdown on "/", a page reached from
 * the owner's Kosher Travel archive, the site lock and locked paths. Anything
 * this file is not sure about goes to the app exactly as before.
 *
 * WHAT IS ANSWERED. The page itself (an ordinary browser visit) and the
 * router's segment prefetches (`Next-Router-Segment-Prefetch`), which are the
 * files Next itself serves for a prerendered page, byte for byte. A full
 * client-side navigation (`RSC: 1` without a segment) still goes to Next: its
 * answer is rendered for the request, not read from a file.
 *
 * AN EDIT IN THE ADMIN STILL SHOWS. The copy in the assets is the one built
 * with this deploy. When the admin saves, Next marks the page's cache tags in
 * the D1 tag cache, exactly what OpenNext checks before it serves a cached
 * page. This file asks the same table (one small query, remembered for 30
 * seconds per isolate): once any of a page's tags is newer than the build, the
 * page goes to the app again and is rendered fresh, as it was before this
 * file existed.
 */

import { staticVariantFor, twinCacheControl, whoTemplateFor, WHO_DOOR_PLACEHOLDER } from "./static-variants";
import { brandFromRequestHeaders } from "./site-brand-core";
import { isAndroidAppHeaders } from "./android-app";
import { prefersMarkdown } from "./markdown-request";
import { edgeLockedPaths, edgeSiteIsLocked } from "./edge-lock";
import { applySiteResponseHeaders, NEXT_ROUTER_VARY } from "./response-headers";

export const PRERENDERED_ASSET_PREFIX = "/_wg-prerendered";
export const PRERENDERED_MANIFEST_PATH = `${PRERENDERED_ASSET_PREFIX}/manifest.json`;
/** Kept in the isolate this long, like the site lock (lib/edge-lock.ts). */
export const PRERENDERED_TAG_CHECK_MS = 30_000;
export const PUBLIC_WWW_HOST = "www.whitegloveitineraries.com";

export type PrerenderedPage = {
  /** Next's cache tags for the page (its .meta file), the ones an admin save marks. */
  tags: string[];
  /** Segment prefetch paths the build wrote (e.g. "/_tree", "/static-variant/privacy/__PAGE__"). */
  segments: string[];
  /**
   * Seconds Next would keep this page before rendering it again, when it is
   * not built once for good. On the production build /about, /privacy,
   * /contact and /terms read the admin's published pages through
   * cachedRead (lib/pages.ts, lib/cache-tags.ts), which caches for
   * DB_CACHE_SECONDS: that read makes the page timed, and adds the
   * "published-pages" and "db-content" tags an admin save marks. Past this
   * window the copy is not served and the app answers, exactly as before:
   * the expiry is the fallback when a save could not mark the tags.
   */
  revalidate?: number;
};

export type PrerenderedManifest = {
  buildId: string;
  /** When the copies were built (ms). A tag marked after this means the copy is old. */
  builtAt: number;
  /** Keyed by the route Next rendered, e.g. "/static-variant/privacy". */
  pages: Record<string, PrerenderedPage>;
};

type RequestLike = { method: string; url: string; headers: { get(name: string): string | null } };

export type PrerenderedChoice =
  /** fill: the door to write into a "Who are you?" copy in place of WHO_DOOR_PLACEHOLDER. */
  | { kind: "html"; route: string; asset: string; fill?: string }
  | { kind: "segment"; route: string; segment: string; asset: string };

/** The asset path of a route's file: "/static-variant" + ".html" -> "/_wg-prerendered/static-variant.html". */
export function htmlAssetPath(route: string): string {
  return `${PRERENDERED_ASSET_PREFIX}${route}.html`;
}

/**
 * The path to ask the assets store for. Cloudflare's html handling answers a
 * "/x.html" request with a redirect to "/x" and serves "x.html" for "/x", so the
 * ".html" is dropped here. Segment files are asked for by their full name.
 */
export function assetFetchPath(asset: string): string {
  return asset.endsWith(".html") ? asset.slice(0, -".html".length) : asset;
}

export function segmentAssetPath(route: string, segment: string): string {
  return `${PRERENDERED_ASSET_PREFIX}${route}.segments${segment}.segment.rsc`;
}

/** Hosts this file may answer for: the public site, and workers.dev (previews). */
export function hostMayUsePrerendered(host: string, env: Record<string, string | undefined> = process.env): boolean {
  const h = host.toLowerCase().split(":")[0].trim();
  if (!h) return false;
  // The booking preview and a configured admin host have their own rules in the middleware.
  const bookingPreview = env.PRIVATE_BOOKING_PREVIEW_HOST?.trim().toLowerCase();
  const adminHost = env.ADMIN_HOST?.trim().toLowerCase();
  if ((bookingPreview && h === bookingPreview) || (adminHost && h === adminHost)) return false;
  return h === PUBLIC_WWW_HOST || h.endsWith(".workers.dev");
}

/**
 * Which prerendered file answers this request, or null when the app must.
 * Mirrors the middleware's path to a twin for a public host; the site lock and
 * the tag check are applied by the caller (they need the network).
 */
export function choosePrerendered(request: RequestLike, manifest: PrerenderedManifest): PrerenderedChoice | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const headers = request.headers;
  if (!hostMayUsePrerendered(headers.get("host") ?? safeHost(request.url))) return null;
  if (brandFromRequestHeaders(headers) !== "itineraries") return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  const twin = staticVariantFor(request);
  if (!twin) return chooseWhoTemplate(request, manifest, url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  // The middleware's own exits before its twin rewrite, for these paths.
  if (path === "/" && isAndroidAppHeaders((name) => headers.get(name))) return null;
  if (path === "/" && prefersMarkdown(headers.get("accept"))) return null;
  if (cameFromKosherArchive(headers, url)) return null;
  const page = manifest.pages[twin];
  if (!page) return null;
  const rsc = headers.get("rsc");
  if (!rsc) {
    // An ordinary visit. `_rsc` without the RSC header is not one the browser makes.
    if (url.searchParams.has("_rsc")) return null;
    return { kind: "html", route: twin, asset: htmlAssetPath(twin) };
  }
  const segment = headers.get("next-router-segment-prefetch");
  if (rsc !== "1" || !segment || headers.get("next-router-prefetch") !== "1") return null;
  if (!page.segments.includes(segment)) return null;
  return { kind: "segment", route: twin, segment, asset: segmentAssetPath(twin, segment) };
}

/**
 * The "Who are you?" door (lib/static-variants.ts, whoTemplateFor): the page
 * only, never its router data (that is Next's, as for every page rendered per
 * request), and not from the Kosher Travel archive.
 */
function chooseWhoTemplate(request: RequestLike, manifest: PrerenderedManifest, url: URL): PrerenderedChoice | null {
  const who = whoTemplateFor(request);
  if (!who || !manifest.pages[who.route]) return null;
  if (request.headers.get("rsc") || url.searchParams.has("_rsc")) return null;
  if (cameFromKosherArchive(request.headers, url)) return null;
  return { kind: "html", route: who.route, asset: htmlAssetPath(who.route), fill: who.door };
}

/** The door written into the copy; a copy without the placeholder is not used. */
export function fillWhoTemplate(html: string, door: string): string | null {
  if (!html.includes(WHO_DOOR_PLACEHOLDER) || !/^[A-Za-z0-9_-]{6,128}$/.test(door)) return null;
  return html.replaceAll(WHO_DOOR_PLACEHOLDER, door);
}

/**
 * What Next sends with the page it renders per request: no-store, and none of
 * the prerender markers (they describe a page built ahead, which the browser
 * may keep for x-nextjs-stale-time; this one it must not keep).
 */
export function whoTemplateHeaders(choice: PrerenderedChoice, requestPath: string): Headers {
  const headers = prerenderedHeaders(choice, requestPath, "private, no-cache, no-store, max-age=0, must-revalidate");
  for (const name of ["x-nextjs-cache", "x-nextjs-prerender", "x-nextjs-stale-time", "x-nextjs-postponed"]) headers.delete(name);
  headers.set("x-wg-prerendered", "template");
  return headers;
}

function safeHost(url: string): string {
  try { return new URL(url).host; } catch { return ""; }
}

/** A link followed from the owner's /site archive on the same host (middleware: kosherSiteRoute). */
function cameFromKosherArchive(headers: RequestLike["headers"], url: URL): boolean {
  const referer = headers.get("referer");
  if (!referer) return false;
  try {
    const from = new URL(referer);
    if (from.host.toLowerCase() !== (headers.get("host") ?? url.host).toLowerCase()) return false;
    return from.pathname === "/site" || from.pathname.startsWith("/site/");
  } catch {
    return false;
  }
}

/** True when the site lock or a locked path covers this path (middleware: siteLockRedirect). */
export async function lockCovers(pathname: string): Promise<boolean> {
  if (await edgeSiteIsLocked()) return true;
  const lockedPaths = await edgeLockedPaths();
  return lockedPaths.some((raw) => {
    const prefix = raw.endsWith("/") ? raw.slice(0, -1) : raw;
    return prefix.length > 0 && (pathname === prefix || pathname.startsWith(prefix + "/"));
  });
}

type D1Like = {
  prepare(sql: string): { bind(...values: unknown[]): { raw(): Promise<unknown[][]> } };
};

type TagRow = { revalidatedAt: number; expire: number | null };
let tagMemory: { until: number; rows: Map<string, TagRow> } | null = null;

/** Tests only. */
export function forgetPrerenderedTagMemory() {
  tagMemory = null;
}

/**
 * Has the admin changed anything this page shows since the build? Same table,
 * keys and rule as OpenNext's D1 tag cache (hasBeenRevalidated). No D1 binding
 * (a preview) means nothing can have been saved. A failed read says "changed",
 * so the page goes to the app, which is never wrong, only slower.
 */
export async function changedSinceBuild(
  db: D1Like | undefined,
  manifest: PrerenderedManifest,
  page: PrerenderedPage,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!db || page.tags.length === 0) return false;
  if (!tagMemory || tagMemory.until <= nowMs) {
    const all = [...new Set(Object.values(manifest.pages).flatMap((p) => p.tags))].map((tag) => cacheKey(manifest.buildId, tag));
    try {
      const rows = await db
        .prepare(`SELECT tag, revalidatedAt, expire FROM revalidations WHERE tag IN (${all.map(() => "?").join(", ")})`)
        .bind(...all)
        .raw();
      const map = new Map<string, TagRow>();
      for (const row of rows) map.set(String(row[0]), { revalidatedAt: Number(row[1] ?? 0), expire: row[2] == null ? null : Number(row[2]) });
      tagMemory = { until: nowMs + PRERENDERED_TAG_CHECK_MS, rows: map };
    } catch {
      return true;
    }
  }
  const rows = tagMemory.rows;
  return page.tags.some((tag) => {
    const row = rows.get(cacheKey(manifest.buildId, tag));
    if (!row) return false;
    if (row.expire != null) return row.expire <= nowMs && row.expire > manifest.builtAt;
    return row.revalidatedAt > manifest.builtAt;
  });
}

/**
 * Is a timed page's copy older than Next would keep it (PrerenderedPage.revalidate)?
 * A page built once for good never is.
 */
export function pastRefreshWindow(manifest: PrerenderedManifest, page: PrerenderedPage, nowMs = Date.now()): boolean {
  if (page.revalidate === undefined) return false;
  if (!(page.revalidate > 0)) return true;
  return nowMs >= manifest.builtAt + page.revalidate * 1000;
}

/** OpenNext's D1 key for a tag: "<buildId>/<tag>" with doubled slashes folded. */
export function cacheKey(buildId: string, tag: string): string {
  return `${buildId}/${tag}`.replaceAll("//", "/");
}

/**
 * The headers Next sends for the same answer (captured from the app on a
 * preview, 16 December 2026): the site headers, private caching (the twin rule
 * in lib/static-variants.ts), and the prerender markers.
 */
export function prerenderedHeaders(choice: PrerenderedChoice, requestPath: string, cacheControl = "private, no-cache, max-age=0, must-revalidate"): Headers {
  const headers = new Headers();
  applySiteResponseHeaders(headers);
  // The same answer keepNothingInSharedCaches gives through Next (lib/static-variants.ts, twinCacheControl).
  headers.set("cache-control", cacheControl);
  // The home page negotiates Markdown, so it varies on Accept (middleware).
  headers.set("vary", requestPath === "/" ? "Accept" : NEXT_ROUTER_VARY);
  headers.set("x-nextjs-cache", "HIT");
  headers.set("x-nextjs-prerender", "1");
  if (choice.kind === "html") {
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("x-nextjs-stale-time", "300");
  } else {
    headers.set("content-type", "text/x-component");
    headers.set("x-nextjs-postponed", "2");
    headers.set("x-nextjs-rewritten-path", choice.route);
  }
  headers.set("x-wg-prerendered", "asset");
  return headers;
}

type AssetsLike = { fetch(input: Request | string, init?: RequestInit): Promise<Response> };

let manifestMemory: Promise<PrerenderedManifest | null> | null = null;

/** Tests only. */
export function forgetPrerenderedManifest() {
  manifestMemory = null;
}

/** The build's manifest, read once per isolate from the assets. Missing means "no copies": the app answers. */
export function loadPrerenderedManifest(assets: AssetsLike | undefined, origin: string): Promise<PrerenderedManifest | null> {
  if (!assets) return Promise.resolve(null);
  manifestMemory ??= assets
    .fetch(new Request(new URL(PRERENDERED_MANIFEST_PATH, origin)))
    .then(async (response) => (response.ok ? ((await response.json()) as PrerenderedManifest) : null))
    .catch(() => null)
    .then((manifest) => {
      if (!manifest) manifestMemory = null; // try again next time
      return manifest;
    });
  return manifestMemory;
}

/**
 * Next checks a prefetch's "_rsc" against a hash of its router headers and
 * answers a mismatch with a redirect to the right one (it keeps caches that
 * ignore Vary from mixing answers up). The browser always sends the right one;
 * anything else is left to Next, so it is answered exactly as before.
 */
export async function rscSearchParamMatches(request: Request): Promise<boolean> {
  const { computeCacheBustingSearchParam, computeLegacyCacheBustingSearchParam } = await import(
    "next/dist/shared/lib/router/utils/cache-busting-search-param"
  );
  const h = request.headers;
  const prefetch = h.get("next-router-prefetch") ?? undefined;
  const args = [
    prefetch === "1" || prefetch === "2" || prefetch === "3" ? prefetch : undefined,
    h.get("next-router-segment-prefetch") ?? undefined,
    h.get("next-router-state-tree") ?? undefined,
    h.get("next-url") ?? undefined,
  ] as const;
  const actual = new URL(request.url).searchParams.get("_rsc");
  if ((await computeCacheBustingSearchParam(...args)) === actual) return true;
  return actual !== null && computeLegacyCacheBustingSearchParam(...args) === actual;
}

export type PrerenderedEnv = { ASSETS?: AssetsLike; NEXT_TAG_CACHE_D1?: D1Like };

/**
 * Answer the request from the prerendered copy, or return null and let the app
 * answer. Never throws: anything unexpected is a null.
 */
export async function servePrerendered(request: Request, env: PrerenderedEnv): Promise<Response | null> {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    if (!env.ASSETS) return null;
    const url = new URL(request.url);
    const manifest = await loadPrerenderedManifest(env.ASSETS, url.origin);
    if (!manifest) return null;
    const choice = choosePrerendered(request, manifest);
    if (!choice) return null;
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
    if (choice.kind === "segment" && !(await rscSearchParamMatches(request))) return null;
    if (await lockCovers(path)) return null;
    if (pastRefreshWindow(manifest, manifest.pages[choice.route])) return null;
    if (await changedSinceBuild(env.NEXT_TAG_CACHE_D1, manifest, manifest.pages[choice.route])) return null;
    const assetHeaders = new Headers();
    const ifNoneMatch = request.headers.get("if-none-match");
    const fill = choice.kind === "html" ? choice.fill : undefined;
    if (ifNoneMatch && choice.kind === "html" && fill === undefined) assetHeaders.set("if-none-match", ifNoneMatch);
    const asset = await env.ASSETS.fetch(new Request(new URL(assetFetchPath(choice.asset), url.origin), { method: request.method, headers: assetHeaders }));
    if (asset.status !== 200 && asset.status !== 304) return null;
    if (fill !== undefined) {
      // GET only: a HEAD has no body to check, and goes to the app as before.
      if (asset.status !== 200 || request.method !== "GET") return null;
      const html = fillWhoTemplate(await asset.text(), fill);
      if (html === null) return null;
      return new Response(html, { status: 200, headers: whoTemplateHeaders(choice, path) });
    }
    const headers = prerenderedHeaders(choice, path, twinCacheControl(request));
    const etag = asset.headers.get("etag");
    if (etag && choice.kind === "html") headers.set("etag", etag);
    return new Response(asset.status === 304 || request.method === "HEAD" ? null : asset.body, { status: asset.status, headers });
  } catch {
    return null;
  }
}
