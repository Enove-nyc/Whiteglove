/**
 * Signed-in /account HTML, kept in the shared store and reused while the
 * account record and account data are unchanged.
 *
 * The page is private, so it is never shared across accounts. The key is the
 * signed-in identity plus a digest of that account's stored record and data,
 * and the deploy version. A miss renders through Next and stores the body.
 */

import { accountKey, dataKey, normalizeId, redisPipeline } from "./account-core";
import { parseAccountSession } from "./account-session";
import { accountCacheVersion } from "./account-cache-version";

const PREFIX = "white-glove:account-html:v1:";
const TTL_S = 60 * 60 * 24;

function cookieValue(header: string | null, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

type Stored = { fp: string; status: number; headers: [string, string][]; body: string };

const assetPresence = new Map<string, { ok: boolean; at: number }>();

async function cachedAssetsPresent(body: string, origin: string, assets?: { fetch(request: Request): Promise<Response> }): Promise<boolean> {
  if (!assets) return true;
  const paths = [...new Set([...body.matchAll(/\/_next\/static\/[^"'\s>]+\.(?:css|js)/g)].map((match) => match[0]))];
  const memo = paths.join("|");
  const remembered = assetPresence.get(memo);
  if (remembered && Date.now() - remembered.at < 30_000) return remembered.ok;
  for (const path of paths) {
    const res = await assets.fetch(new Request(new URL(path, origin)));
    if (!res.ok) {
      assetPresence.set(memo, { ok: false, at: Date.now() });
      return false;
    }
  }
  assetPresence.set(memo, { ok: true, at: Date.now() });
  return true;
}

const hotHtml = new Map<string, { at: number; response: { status: number; headers: [string, string][]; body: string } }>();
const HOT_MS = 10 * 60_000;

export async function serveAccountHtml(
  request: Request,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  render: () => Promise<Response>,
  version: string,
  assets?: { fetch(request: Request): Promise<Response> },
  hitOnly = false,
): Promise<Response | null> {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  const appHome = url.pathname === "/app" && (!url.search || url.search === "?enter=1");
  const itinerary = url.pathname === "/itinerary";
  if ((url.pathname !== "/account" || url.search) && !appHome && !itinerary) return null;
  if (request.headers.get("rsc") || request.headers.get("next-router-prefetch")) return null;
  const accept = request.headers.get("accept") ?? "";
  if (accept && !accept.includes("text/html") && !accept.includes("*/*")) return null;
  const rawCookie = cookieValue(request.headers.get("cookie"), "white_glove_account");
  let cookie = rawCookie;
  if (cookie && cookie.includes("%")) {
    try { cookie = decodeURIComponent(cookie); } catch { /* keep the raw value */ }
  }
  const email = parseAccountSession(cookie) || (rawCookie ? parseAccountSession(rawCookie) : null);
  if (!email) return null;
  const id = normalizeId(email);
  let build = version;
  if (!build && assets) {
    const { loadPrerenderedManifest } = await import("./prerendered-front");
    const manifest = await loadPrerenderedManifest(assets, url.origin).catch(() => null);
    if (manifest?.buildId) build = manifest.buildId;
  }
  const dataVersion = await accountCacheVersion(id);
  const edge = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const edgeKey = cookie ? "https://account-html.whiteglove.internal/" + (await sha256(cookie + "\n" + url.pathname + url.search + "\n" + build + "\n" + dataVersion)) : "";
  if (edge && edgeKey) {
    const hit = await edge.match(edgeKey);
    if (hit && hit.status === 200) {
      const body = await hit.text();
      if (build || await cachedAssetsPresent(body, url.origin, assets)) {
        const headers = new Headers(hit.headers);
        headers.set("x-wg-account-html", "hit");
        headers.set("cache-control", "private, no-store");
        return new Response(body, { status: 200, headers });
      }
    }
  }
  const hotKey = id + "\n" + url.pathname + url.search + "\n" + dataVersion;
  const hot = hotHtml.get(hotKey);
  if (hot && Date.now() - hot.at < HOT_MS && (build || await cachedAssetsPresent(hot.response.body, url.origin, assets))) {
    const headers = new Headers(hot.response.headers);
    headers.set("x-wg-account-html", "hit");
    headers.set("cache-control", "private, no-store");
    return new Response(hot.response.body, { status: 200, headers });
  }
  if (hot) hotHtml.delete(hotKey);
  const rows = await redisPipeline<string | null>([
    ["GET", accountKey(id)],
    ["GET", dataKey(id)],
  ]);
  if (!rows) return null;
  const fp = await sha256([build, id, rows[0] ?? "", rows[1] ?? ""].join("\n"));
  const key = PREFIX + (await sha256(id + "\n" + build + "\n" + url.pathname + url.search));
  const cached = await redisPipeline<string | null>([["GET", key]]);
  const raw = cached?.[0];
  if (typeof raw === "string" && raw) {
    try {
      const entry = JSON.parse(raw) as Stored;
      if (entry.fp === fp && entry.status === 200 && typeof entry.body === "string" && entry.body && (build || await cachedAssetsPresent(entry.body, url.origin, assets))) {
        const headers = new Headers(entry.headers);
        headers.set("x-wg-account-html", "hit");
        headers.set("cache-control", "private, no-store");
        if (hotHtml.size > 40) hotHtml.clear();
        hotHtml.set(hotKey, { at: Date.now(), response: { status: 200, headers: entry.headers, body: entry.body } });
        if (edge && edgeKey) ctx.waitUntil(edge.put(edgeKey, new Response(entry.body, { status: 200, headers: { "cache-control": "max-age=600", "content-type": "text/html; charset=utf-8" } })).catch(() => undefined));
        return new Response(entry.body, { status: 200, headers });
      }
    } catch {
      /* render */
    }
  }
  if (hitOnly) return null;
  const response = await render();
  if (response.status !== 200) return response;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("text/html") || response.headers.has("set-cookie")) return response;
  const body = await response.text();
  const headers = [...response.headers.entries()].filter(([name]) => name.toLowerCase() !== "set-cookie" && name.toLowerCase() !== "content-length");
  const stored: Stored = { fp, status: 200, headers, body };
  ctx.waitUntil(redisPipeline([["SET", key, JSON.stringify(stored), "EX", TTL_S]]).then(() => undefined).catch(() => undefined));
  const out = new Response(body, { status: 200, headers });
  out.headers.set("x-wg-account-html", "miss");
  if (edge && edgeKey) ctx.waitUntil(edge.put(edgeKey, new Response(body, { status: 200, headers: { "cache-control": "max-age=600", "content-type": "text/html; charset=utf-8" } })).catch(() => undefined));
  if (hotHtml.size > 40) hotHtml.clear();
  hotHtml.set(hotKey, { at: Date.now(), response: { status: 200, headers, body } });
  return out;
}
