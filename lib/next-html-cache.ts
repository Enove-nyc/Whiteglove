/**
 * Short HTML cache for pages that still render through Next.
 *
 * Isolate memory plus the edge Cache API. Only signed-out document requests
 * are cached: any white_glove_* cookie or an Authorization header skips the
 * cache entirely, so signed-in HTML is never stored or served from it.
 * The key includes the deploy version, the path and query, a hash of the
 * remaining cookies, and Accept-Language.
 *
 * Only GET document requests, only 200 HTML without Set-Cookie.
 */

type EdgeCache = { match(key: string): Promise<Response | undefined>; put(key: string, response: Response): Promise<void> };

const isolate = new Map<string, { body: ArrayBuffer; headers: [string, string][]; status: number; until: number }>();
const TTL_MS = 30_000;
const MAX_ISOLATE = 40;

export const PRIVATE_DATA_PATH = /^\/(i|t|a|f|p|form|forms|proposal|addons|group|unsubscribe|verification|access|account|embed|private-booking|save-booking|my-route|clients|advisor|agency|team|payments|pipeline|command-center|commissions|suppliers|history|activity|alerts|login|app)(\/|$)/;

async function sha(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function hasSessionOrAuth(request: Request): boolean {
  if (request.headers.get("authorization")) return true;
  return /(^|;\s*)white_glove_/.test(request.headers.get("cookie") ?? "");
}

function isDocumentGet(request: Request): boolean {
  if (request.method !== "GET") return false;
  if (request.headers.get("rsc") === "1" || request.headers.get("next-router-prefetch")) return false;
  const accept = request.headers.get("accept") ?? "";
  if (!accept.includes("text/html")) return false;
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/") || path.startsWith("/_next/") || path.startsWith("/admin")) return false;
  // Trip, token and account pages: their HTML follows stored trip data, which
  // this short cache cannot check, so a revoked or edited trip must render fresh.
  if (PRIVATE_DATA_PATH.test(path)) return false;
  return true;
}

async function cacheKey(request: Request, version: string): Promise<string> {
  const url = new URL(request.url);
  const cookies = request.headers.get("cookie") ?? "";
  const cookieHash = await sha(cookies);
  const id = await sha([version, url.pathname, url.search, cookieHash, "signed-out", request.headers.get("accept-language") ?? ""].join("\n"));
  return "https://next-html-cache.internal/" + id;
}

function setsCookie(response: Response): boolean {
  if (response.headers.has("set-cookie")) return true;
  const listed = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return listed.length > 0;
}

function restore(entry: { body: ArrayBuffer; headers: [string, string][]; status: number }): Response {
  return new Response(entry.body.slice(0), { status: entry.status, headers: entry.headers });
}

export async function readNextHtmlCache(request: Request, version: string): Promise<Response | null> {
  if (!isDocumentGet(request) || hasSessionOrAuth(request)) return null;
  const key = await cacheKey(request, version);
  if (!key) return null;
  const local = isolate.get(key);
  if (local && local.until > Date.now()) return restore(local);
  const cache = (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
  if (!cache) return null;
  const hit = await cache.match(key).catch(() => undefined);
  if (!hit) return null;
  const body = await hit.arrayBuffer();
  const headers = [...hit.headers.entries()];
  isolate.set(key, { body, headers, status: hit.status, until: Date.now() + TTL_MS });
  return new Response(body.slice(0), { status: hit.status, headers });
}

export async function storeNextHtmlCache(request: Request, response: Response, version: string, waitUntil: (p: Promise<unknown>) => void): Promise<void> {
  if (!isDocumentGet(request) || hasSessionOrAuth(request)) return;
  if (response.status !== 200) return;
  if (setsCookie(response)) return;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("text/html")) return;
  const key = await cacheKey(request, version);
  if (!key) return;
  const body = await response.clone().arrayBuffer();
  const headers = [...response.headers.entries()].filter(([name]) => name.toLowerCase() !== "set-cookie");
  if (isolate.size >= MAX_ISOLATE) isolate.delete(isolate.keys().next().value as string);
  isolate.set(key, { body, headers, status: 200, until: Date.now() + TTL_MS });
  const cache = (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
  if (!cache) return;
  const stored = new Response(body.slice(0), { status: 200, headers: [...headers, ["cache-control", "public, max-age=30"]] });
  waitUntil(cache.put(key, stored).catch(() => undefined));
}
