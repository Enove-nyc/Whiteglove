/**
 * Signed-out HTML cache for /itinerary, /i/<share> and /i/<share>/print.
 *
 * Only a visitor with no site session cookie and no Authorization header can
 * be served from it, and only a 200 HTML answer with no Set-Cookie is stored.
 * A share is checked on every request: if the share key is gone (turned off),
 * or the share is a private "self" link, the cache is not used and the app
 * answers. The key includes the trip's updatedAt, so an edit misses the old
 * copy. /itinerary and the share page also include the UTC date, because
 * their border costs use today's date.
 */
import { getAccountData, readJson, shareKey, withTrips } from "./account-core";
import { hostMayUsePrerendered } from "./prerendered-front";
import { readBrand } from "./business-brand-store";
import { recordTripShareOpenThin } from "./trip-app-cache";

type EdgeCache = {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
};

const MAX_AGE_S = 300;
const STATUS = "x-wg-signed-out-cache";
const STORED_AT = "x-wg-signed-out-stored-at";

type Kind = "itinerary" | "share" | "print";

function edgeCache(): EdgeCache | undefined {
  return (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
}

function hasSiteCookie(cookie: string | null): boolean {
  return /(^|;\s*)white_glove_/.test(cookie ?? "");
}

export function signedOutCacheTarget(request: Request): { kind: Kind; shareId: string } | null {
  if (request.method !== "GET") return null;
  if (request.headers.get("authorization")) return null;
  if (hasSiteCookie(request.headers.get("cookie"))) return null;
  if (request.headers.get("rsc") || request.headers.get("next-router-prefetch")) return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  if (!hostMayUsePrerendered(request.headers.get("host") ?? url.host)) return null;
  if (url.search) return null;
  if (url.pathname === "/itinerary") return { kind: "itinerary", shareId: "" };
  const print = /^\/i\/([A-Za-z0-9_-]{6,128})\/print$/.exec(url.pathname);
  if (print) return { kind: "print", shareId: print[1] };
  const share = /^\/i\/([A-Za-z0-9_-]{6,128})$/.exec(url.pathname);
  if (share) return { kind: "share", shareId: share[1] };
  return null;
}

async function shareVersion(shareId: string): Promise<{ version: string; ownerEmail: string } | null> {
  const share = await readJson<{ ownerEmail?: string; kind?: string }>(shareKey(shareId));
  if (!share?.ownerEmail) return null;
  if (share.kind === "self") return null;
  const data = await getAccountData(share.ownerEmail);
  if (!data) return null;
  const trip = withTrips(data).trips.find((t) => t.shareId === shareId);
  const itinerary = trip?.itinerary ?? data.itinerary;
  if (!itinerary) return null;
  const brand = await readBrand(share.ownerEmail).catch(() => null);
  const brandAt = brand && typeof brand === "object" && "updatedAt" in brand ? String((brand as { updatedAt?: string }).updatedAt ?? "") : "";
  return { version: [trip?.updatedAt ?? "", data.updatedAt ?? "", brandAt].join("|"), ownerEmail: share.ownerEmail };
}

function cacheUrl(kind: Kind, shareId: string, version: string, day: string): string {
  return "https://signed-out-cache.internal/v1/" + kind + "/" + encodeURIComponent(shareId) + "/" + encodeURIComponent(version) + "/" + day;
}

function mark(response: Response, status: "hit" | "miss" | "bypass"): Response {
  const headers = new Headers(response.headers);
  headers.set(STATUS, status);
  headers.set("cache-control", "private, no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function handleSignedOutPageCache(
  request: Request,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  renderFromApp: () => Promise<Response>,
): Promise<Response | null> {
  const target = signedOutCacheTarget(request);
  if (!target) return null;
  const cache = edgeCache();
  if (!cache) return null;

  const day = target.kind === "print" ? "any" : new Date().toISOString().slice(0, 10);
  let version = "guest";
  let ownerEmail = "";
  if (target.kind !== "itinerary") {
    const found = await shareVersion(target.shareId);
    if (!found) return null;
    version = found.version;
    ownerEmail = found.ownerEmail;
  }
  const key = cacheUrl(target.kind, target.shareId, version, day);

  try {
    const hit = await cache.match(key);
    if (hit && hit.status === 200) {
      const storedAt = Number(hit.headers.get(STORED_AT) ?? "");
      if (Number.isFinite(storedAt) && Date.now() - storedAt <= MAX_AGE_S * 1000) {
        if (target.kind === "share" && ownerEmail) {
          ctx.waitUntil(recordTripShareOpenThin({
            route: { shareId: target.shareId },
            ownerEmail,
            viewerEmail: null,
            viewerRecord: null,
            ownerRecord: null,
          } as never).catch(() => undefined));
        }
        return mark(new Response(hit.body, { status: 200, headers: hit.headers }), "hit");
      }
    }
  } catch {
    /* miss */
  }

  const response = await renderFromApp();
  const type = response.headers.get("content-type") ?? "";
  if (response.status === 200 && type.includes("text/html") && !response.headers.has("set-cookie")) {
    const html = await response.text();
    const headers = new Headers(response.headers);
    headers.delete("set-cookie");
    headers.set("cache-control", "public, max-age=" + MAX_AGE_S);
    headers.set(STORED_AT, String(Date.now()));
    const stored = new Response(html, { status: 200, headers });
    const write = cache.put(key, stored).catch(() => undefined);
    ctx.waitUntil(write);
    return mark(new Response(html, { status: 200, headers: response.headers }), "miss");
  }
  return mark(response, "bypass");
}
