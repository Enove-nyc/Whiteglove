/**
 * Signed-out HTML cache for /itinerary, /i/<share> and /i/<share>/print.
 *
 * SAFETY RULES:
 * 1. Never serves or stores responses for requests carrying a white_glove_*
 *    session cookie or an Authorization header.
 * 2. Never stores responses with status !== 200, non-HTML content-type, or
 *    Set-Cookie headers.
 * 3. Never caches private ("self") shares or unknown/revoked/deleted shares.
 * 4. Every share/print request performs a cheap Redis verification before
 *    serving a hit:
 *      - shareKey(shareId) must exist and not be kind === "self"
 *      - accountKey(ownerEmail) and dataKey(ownerEmail) must exist (catches
 *        account deletion immediately)
 *      - the trip must still exist and not have shareId in revokedShareIds
 *        (catches trip deletion and share revocation immediately)
 *      - the cache key includes trip.updatedAt, data.updatedAt (and brand
 *        updatedAt for print), so any edit misses immediately.
 * 5. Language and locale (?lang=en|es|he, lang cookie, primary Accept-Language)
 *    and mobile/desktop device class (for share page promotions) are part of
 *    the cache key so Hebrew and English never cross.
 * 6. Stampede protection without Durable Objects:
 *      - In-isolate in-flight coalescing shares one render across concurrent
 *        requests for the same key.
 *      - Cross-isolate short Redis lock (SET ... NX EX 8) lets concurrent
 *        isolates wait briefly and reuse the newly cached HTML, and serializes
 *        stale-while-revalidate background refreshes.
 */
import { accountKey, dataKey, normalizeId, readJson, redis, redisPipeline, shareKey, withTrips } from "./account-core";
import { hostMayUsePrerendered } from "./prerendered-front";
import { readBrand } from "./business-brand-store";
import { recordTripShareOpenThin } from "./trip-app-cache";
import type { AccountData } from "./account-store";

export type EdgeCache = {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
};

export const FRESH_TTL_S = 300;
export const STALE_TTL_S = 3600;
export const LOCK_TTL_S = 8;
export const CACHE_STATUS_HEADER = "x-wg-signed-out-cache";
const STORED_AT_HEADER = "x-wg-signed-out-stored-at";
const VALID_LANGS = new Set(["en", "es", "he"]);

export type SignedOutPageKind = "itinerary" | "share" | "print";

export type SignedOutCacheTarget = {
  kind: SignedOutPageKind;
  shareId: string;
  lang: "en" | "es" | "he";
  langCookie: string;
  acceptLang: string;
  device: "m" | "d";
};

export type ShareState = {
  version: string;
  ownerEmail: string;
};

export type SignedOutCacheDeps = {
  cache?: EdgeCache;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  readShareState?: (shareId: string, kind: "share" | "print") => Promise<ShareState | null>;
  acquireLock?: (lockKey: string, ttlSeconds: number) => Promise<boolean>;
  releaseLock?: (lockKey: string) => Promise<void>;
  recordOpen?: (shareId: string, ownerEmail: string) => Promise<unknown>;
};

type RenderedHtml = {
  status: number;
  headers: [string, string][];
  body: string;
  cacheable: boolean;
};

const inflight = new Map<string, Promise<RenderedHtml>>();

function defaultEdgeCache(): EdgeCache | undefined {
  return (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasSiteCookie(cookie: string | null): boolean {
  return /(^|;\s*)white_glove_/.test(cookie ?? "");
}

function extractLangCookie(cookie: string | null): string {
  if (!cookie) return "";
  for (const part of cookie.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim().toLowerCase();
    if (name === "wg_lang" || name === "wg-lang" || name === "next_locale" || name === "lang") {
      const val = part.slice(i + 1).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 16);
      if (val) return val;
    }
  }
  return "";
}

function extractPrimaryAcceptLang(header: string | null): string {
  if (!header) return "";
  const first = header.split(",")[0]?.split(";")[0]?.trim().toLowerCase() ?? "";
  const primary = first.split("-")[0]?.replace(/[^a-z]/g, "").slice(0, 8) ?? "";
  return primary;
}

export function signedOutCacheTarget(request: Request): SignedOutCacheTarget | null {
  if (request.method !== "GET") return null;
  if (request.headers.get("authorization")) return null;
  const cookie = request.headers.get("cookie");
  if (hasSiteCookie(cookie)) return null;
  if (request.headers.get("rsc") || request.headers.get("next-router-prefetch")) return null;

  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  if (!hostMayUsePrerendered(request.headers.get("host") ?? url.host)) return null;

  // Only an optional single ?lang=en|es|he query parameter is allowed.
  let lang: "en" | "es" | "he" = "en";
  let seenLang = false;
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "lang" && !seenLang && VALID_LANGS.has(value)) {
      lang = value as "en" | "es" | "he";
      seenLang = true;
    } else {
      return null;
    }
  }

  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const langCookie = extractLangCookie(cookie);
  const acceptLang = extractPrimaryAcceptLang(request.headers.get("accept-language"));
  const device: "m" | "d" = /Mobi|Android/i.test(request.headers.get("user-agent") ?? "") ? "m" : "d";

  if (path === "/itinerary") {
    return { kind: "itinerary", shareId: "", lang, langCookie, acceptLang, device: "d" };
  }
  const print = /^\/i\/([A-Za-z0-9_-]{6,128})\/print$/.exec(path);
  if (print) {
    return { kind: "print", shareId: print[1], lang, langCookie, acceptLang, device: "d" };
  }
  const share = /^\/i\/([A-Za-z0-9_-]{6,128})$/.exec(path);
  if (share) {
    return { kind: "share", shareId: share[1], lang, langCookie, acceptLang, device };
  }
  return null;
}

/**
 * Cheap Redis verification for share & print views.
 * Checks share existence, non-self kind, account existence, trip existence,
 * non-revocation, and returns the version string keyed by trip/account/brand updatedAt.
 * Returns null on any missing/deleted/revoked/private state or Redis error (fail-closed).
 */
export async function readShareState(shareId: string, kind: "share" | "print"): Promise<ShareState | null> {
  const share = await readJson<{ ownerEmail?: string; kind?: string }>(shareKey(shareId));
  if (!share?.ownerEmail) return null;
  if (share.kind === "self") return null;

  const normalized = normalizeId(share.ownerEmail);
  const rows = await redisPipeline<string | null>([
    ["GET", accountKey(normalized)],
    ["GET", dataKey(normalized)],
    ["GET", "white-glove:share-expiry:" + shareId],
  ]);
  if (!rows || !rows[0] || !rows[1]) return null;
  // An expired link shows "not available" to everyone but the owner (getSharedItineraryByShareId).
  let expiry = "";
  if (rows[2]) {
    try {
      const until = (JSON.parse(rows[2]) as { until?: unknown }).until;
      if (typeof until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(until)) expiry = until;
    } catch {
      return null;
    }
  }
  if (expiry && expiry < new Date().toISOString().slice(0, 10)) return null;
  // The owner's name is on the page ("Shared by").
  let ownerName = "";
  try {
    const name = (JSON.parse(rows[0]) as { name?: unknown }).name;
    ownerName = typeof name === "string" ? name : "";
  } catch {
    return null;
  }

  let data: AccountData;
  try {
    data = JSON.parse(rows[1]) as AccountData;
  } catch {
    return null;
  }

  const hasTripsArray = Array.isArray(data.trips) && data.trips.length > 0;
  const trip = withTrips(data).trips.find((t) => t.shareId === shareId);
  if (hasTripsArray && !trip) return null;
  if (trip?.revokedShareIds?.includes(shareId)) return null;

  const itinerary = trip?.itinerary ?? data.itinerary;
  if (!itinerary) return null;

  let brandAt = "";
  if (kind === "print") {
    const brand = await readBrand(share.ownerEmail).catch(() => null);
    brandAt = brand && typeof brand === "object" && "updatedAt" in brand ? String((brand as { updatedAt?: string }).updatedAt ?? "") : "";
  }

  return {
    version: [trip?.updatedAt ?? "", data.updatedAt ?? "", brandAt, expiry, encodeURIComponent(ownerName)].join("|"),
    ownerEmail: share.ownerEmail,
  };
}

export function buildSignedOutCacheUrl(target: SignedOutCacheTarget, version: string, day: string): string {
  const locale = [target.lang, target.langCookie, target.acceptLang, target.device].join("~");
  return (
    // v3: entries stored by earlier deploys can hold the owner email (served as stale for up to an hour), so start a fresh namespace.
    "https://signed-out-cache.internal/v3/" +
    target.kind +
    "/" +
    encodeURIComponent(target.shareId || "guest") +
    "/" +
    encodeURIComponent(locale) +
    "/" +
    encodeURIComponent(version) +
    "/" +
    day
  );
}

function lockKeyFor(cacheKey: string): string {
  // Compact deterministic hash to keep Redis key short.
  let h = 2166136261;
  for (let i = 0; i < cacheKey.length; i++) {
    h ^= cacheKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return "white-glove:so-cache-lock:" + (h >>> 0).toString(36) + ":" + cacheKey.length;
}

async function defaultAcquireLock(key: string, ttlSeconds: number): Promise<boolean> {
  const res = await redis<string | null>(["SET", key, "1", "NX", "EX", ttlSeconds]);
  // If Redis is not configured, res is undefined: allow rendering rather than blocking.
  if (res === undefined) return true;
  return res.result === "OK";
}

async function defaultReleaseLock(key: string): Promise<void> {
  await redis<number>(["DEL", key]).catch(() => undefined);
}

function mark(response: Response, status: "hit" | "stale" | "miss" | "coalesced" | "wait-hit" | "bypass"): Response {
  const headers = new Headers(response.headers);
  headers.set(CACHE_STATUS_HEADER, status);
  headers.set("cache-control", "private, no-store");
  headers.delete(STORED_AT_HEADER);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function toStoredResponse(rendered: RenderedHtml, nowMs: number): Response {
  const headers = new Headers(rendered.headers);
  headers.delete("set-cookie");
  headers.set("cache-control", "public, max-age=" + STALE_TTL_S);
  headers.set(STORED_AT_HEADER, String(nowMs));
  return new Response(rendered.body, { status: 200, headers });
}

function fromRendered(rendered: RenderedHtml, status: "miss" | "coalesced" | "wait-hit" | "bypass"): Response {
  const headers = new Headers(rendered.headers);
  return mark(new Response(rendered.body, { status: rendered.status, headers }), status);
}

async function renderOnce(renderFromApp: () => Promise<Response>): Promise<RenderedHtml> {
  const response = await renderFromApp();
  const type = response.headers.get("content-type") ?? "";
  const cacheable = response.status === 200 && type.includes("text/html") && !response.headers.has("set-cookie");
  const body = await response.text();
  const headers: [string, string][] = [];
  response.headers.forEach((v, k) => headers.push([k, v]));
  return { status: response.status, headers, body, cacheable };
}

export function clearInflightSignedOutCache(): void {
  inflight.clear();
}

export async function handleSignedOutPageCache(
  request: Request,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  renderFromApp: () => Promise<Response>,
  deps?: SignedOutCacheDeps,
): Promise<Response | null> {
  const target = signedOutCacheTarget(request);
  if (!target) return null;

  const cache = deps?.cache ?? defaultEdgeCache();
  if (!cache) return null;

  const nowMs = deps?.now ? deps.now() : Date.now();
  const sleep = deps?.sleep ?? defaultSleep;
  const getShareState = deps?.readShareState ?? readShareState;
  const acquireLock = deps?.acquireLock ?? defaultAcquireLock;
  const releaseLock = deps?.releaseLock ?? defaultReleaseLock;
  const recordOpen =
    deps?.recordOpen ??
    ((shareId: string, ownerEmail: string) =>
      recordTripShareOpenThin({
        route: { shareId },
        ownerEmail,
        viewerEmail: null,
        viewerRecord: null,
        ownerRecord: null,
      } as never));

  const day = target.kind === "print" ? "any" : new Date(nowMs).toISOString().slice(0, 10);
  let version = "guest";
  let ownerEmail = "";
  if (target.kind !== "itinerary") {
    const state = await getShareState(target.shareId, target.kind);
    if (!state) return null;
    version = state.version;
    ownerEmail = state.ownerEmail;
  }

  const key = buildSignedOutCacheUrl(target, version, day);
  const lockKey = lockKeyFor(key);

  const noteOpenIfShare = () => {
    if (target.kind === "share" && ownerEmail) {
      ctx.waitUntil(Promise.resolve(recordOpen(target.shareId, ownerEmail)).catch(() => undefined));
    }
  };

  // 1. Check Cache API for fresh or stale-while-revalidate copy.
  try {
    const hit = await cache.match(key);
    if (hit && hit.status === 200) {
      const storedAt = Number(hit.headers.get(STORED_AT_HEADER) ?? "");
      const ageMs = nowMs - storedAt;
      if (Number.isFinite(storedAt) && ageMs >= 0 && ageMs <= FRESH_TTL_S * 1000) {
        noteOpenIfShare();
        return mark(new Response(hit.body, { status: 200, headers: hit.headers }), "hit");
      }
      if (Number.isFinite(storedAt) && ageMs > FRESH_TTL_S * 1000 && ageMs <= STALE_TTL_S * 1000) {
        noteOpenIfShare();
        ctx.waitUntil(
          (async () => {
            const locked = await acquireLock(lockKey, LOCK_TTL_S).catch(() => false);
            if (!locked) return;
            try {
              const refreshed = await renderOnce(renderFromApp);
              if (refreshed.cacheable) {
                await cache.put(key, toStoredResponse(refreshed, deps?.now ? deps.now() : Date.now())).catch(() => undefined);
              }
            } finally {
              await releaseLock(lockKey).catch(() => undefined);
            }
          })().catch(() => undefined),
        );
        return mark(new Response(hit.body, { status: 200, headers: hit.headers }), "stale");
      }
    }
  } catch {
    /* treat cache errors as a miss */
  }

  // 2. In-isolate stampede coalescing (registered synchronously before any await).
  const existing = inflight.get(key);
  if (existing) {
    const rendered = await existing;
    return fromRendered(rendered, rendered.cacheable ? "coalesced" : "bypass");
  }

  let waitedHit: Response | null = null;
  const work = (async () => {
    let locked = false;
    try {
      // 3. Cross-isolate stampede lock: if another isolate is rendering this key,
      // wait briefly for it to populate the cache before doing a duplicate SSR.
      locked = await acquireLock(lockKey, LOCK_TTL_S).catch(() => true);
      if (!locked) {
        // Up to about 6 s, under the 8 s lock TTL: a cold print or share render can take longer than 1.4 s.
        for (const delay of [200, 400, 800, 1200, 1600, 1800]) {
          await sleep(delay);
          try {
            const waited = await cache.match(key);
            if (waited && waited.status === 200) {
              waitedHit = waited;
              const body = await waited.clone().text();
              const headers: [string, string][] = [];
              waited.headers.forEach((v, k) => headers.push([k, v]));
              return { status: 200, headers, body, cacheable: true };
            }
          } catch {
            /* keep waiting */
          }
        }
      }

      const rendered = await renderOnce(renderFromApp);
      if (rendered.cacheable) {
        // Store before this render finishes, so the cross-isolate lock is only
        // released (below) once the copy is readable. Otherwise another isolate
        // waiting on the lock, or arriving after it was released, could miss
        // and render the same cold key a second time (P586-03).
        await cache.put(key, toStoredResponse(rendered, deps?.now ? deps.now() : Date.now())).catch(() => undefined);
      }
      return rendered;
    } finally {
      inflight.delete(key);
      if (locked) {
        await releaseLock(lockKey).catch(() => undefined);
      }
    }
  })();

  inflight.set(key, work);
  const rendered = await work;
  if (waitedHit) {
    noteOpenIfShare();
    return fromRendered(rendered, "wait-hit");
  }
  return fromRendered(rendered, rendered.cacheable ? "miss" : "bypass");
}
