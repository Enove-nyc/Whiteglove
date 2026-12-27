/**
 * Short HTML cache for pages that still render through Next.
 *
 * Isolate memory plus the edge Cache API. The key includes the deploy version,
 * the path and query, a hash of the request cookies (so one visitor's private
 * HTML is never served to another), and, when an account cookie is present,
 * that account's data fingerprint (updatedAt). A write that changes the
 * account data changes the fingerprint, so the next read misses.
 *
 * Only GET document requests, only 200 HTML without Set-Cookie.
 */
import { accountCookieName } from "./account-session";
import { dataKey, readJson, readSessionEmail } from "./account-core";

type EdgeCache = { match(key: string): Promise<Response | undefined>; put(key: string, response: Response): Promise<void> };

const isolate = new Map<string, { body: ArrayBuffer; headers: [string, string][]; status: number; until: number }>();
const TTL_MS = 30_000;
const MAX_ISOLATE = 40;

function cookieMap(header: string | null): Map<string, string> {
  const jar = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || jar.has(name)) continue;
    jar.set(name, part.slice(i + 1).trim());
  }
  return jar;
}

async function sha(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function isDocumentGet(request: Request): boolean {
  if (request.method !== "GET") return false;
  if (request.headers.get("rsc") === "1" || request.headers.get("next-router-prefetch")) return false;
  const accept = request.headers.get("accept") ?? "";
  if (!accept.includes("text/html")) return false;
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/") || path.startsWith("/_next/") || path.startsWith("/admin")) return false;
  return true;
}

async function cacheKey(request: Request, version: string): Promise<string | null> {
  const url = new URL(request.url);
  const cookies = request.headers.get("cookie") ?? "";
  const jar = cookieMap(cookies);
  const account = jar.get(accountCookieName());
  let fingerprint = "anon";
  if (account) {
    const email = readSessionEmail(account);
    if (!email) return null;
    const data = await readJson<{ updatedAt?: string }>(dataKey(email)).catch(() => null);
    if (!data?.updatedAt) return null;
    fingerprint = email + ":" + data.updatedAt;
  }
  const cookieHash = await sha(cookies);
  const id = await sha([version, url.pathname, url.search, cookieHash, fingerprint, request.headers.get("accept-language") ?? ""].join("\n"));
  return "https://next-html-cache.internal/" + id;
}

function restore(entry: { body: ArrayBuffer; headers: [string, string][]; status: number }): Response {
  return new Response(entry.body.slice(0), { status: entry.status, headers: entry.headers });
}

export async function readNextHtmlCache(request: Request, version: string): Promise<Response | null> {
  if (!isDocumentGet(request)) return null;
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
  if (!isDocumentGet(request)) return;
  if (response.status !== 200) return;
  if (response.headers.has("set-cookie")) return;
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
