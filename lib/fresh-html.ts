/**
 * Freshness-checked signed-out HTML, rendered by this deploy and kept in the
 * shared store (Upstash), for:
 *   - the public pages /itinerary, /follow-flight, /show-card (each also with
 *     ?lang=en|es|he) and /book;
 *   - a shared trip, /i/<share> (optionally ?lang=en|es|he).
 *
 * WHY NOT A BUILD-TIME COPY. A copy saved during the build is rendered without
 * the deployed Worker's settings and store: the build has neither the
 * dashboard vars nor the Upstash secrets. The signed-out /itinerary copy lost
 * the "Travel essentials for this trip" block (its cards come from the stored
 * Travel Essentials settings) and every copy pointed og:image at localhost.
 * Here the page is rendered once by the deployed app, with its real settings,
 * and reused only while what it was rendered from is unchanged.
 *
 * FRESHNESS. Every request, hit or miss, reads a digest of every stored value
 * the page renders from (one Upstash round trip; a Lua script returns SHA-1s
 * so large values are not transferred, or plain GETs where scripts fail).
 * The copy is served only when that fingerprint, the deploy version and the
 * UTC day all equal the ones it was rendered with, and it is under
 * FRESH_HTML_TTL_S old. Anything else renders again through the app.
 *   - Public pages: Travel Essentials, Travelpayouts, Stay22, border
 *     crossings, planner assumptions and site content.
 *   - A shared trip: additionally the share record, its expiry, the owner's
 *     account record and account data (any trip edit, revocation, deletion or
 *     rename), and the traveler-door record when there is no share.
 * Any store error fails closed: null, so the request goes on as before.
 *
 * NEVER FOR A SIGNED-IN OR PRIVATE REQUEST. Any white_glove_* or __Host-wg-*
 * cookie, an Authorization header, router (RSC) requests, other query
 * strings, other hosts or brands, the owner's /site archive referer and a
 * locked path all skip this file, before anything is read. A private ("self")
 * share is never cached. Only a 200 HTML answer without Set-Cookie is stored.
 */
import { accountKey, dataKey, normalizeId, redisConfig, redisPipeline, shareKey, travelerShareKey } from "./account-core";
import { storeReadFailed, withStoreReadHealth } from "./store-read-health";
import { rememberShareVariant, SHARE_REFRESH_HEADER } from "./share-refresh";
import { hostMayUsePrerendered, lockCovers } from "./prerendered-front";
import { brandFromRequestHeaders } from "./site-brand-core";

export const FRESH_HTML_TTL_S = 900;
export const FRESH_HTML_HEADER = "x-wg-fresh-html";
export const FRESH_HTML_PREFIX = "white-glove:fresh-html:v1:";
const MAX_BODY_CHARS = 1_000_000;

/** Stored values every one of these pages renders from (layout, essentials, planner, promotions). */
export const SITE_DEPENDENCIES = [
  "white-glove:travel-essentials",
  "white-glove:travelpayouts",
  "white-glove:stay22",
  "white-glove:border-crossings",
  "white-glove:planner-assumptions",
  "white-glove:content",
];

export const FRONT_PATHS = new Set(["/itinerary", "/follow-flight", "/show-card", "/book", "/save-booking"]);
const LANGS = new Set(["en", "es", "he"]);
const PRIVATE_COOKIE = /(^|;\s*)(white_glove_|__Host-wg-)/;

export function shareExpiryKey(shareId: string): string {
  return "white-glove:share-expiry:" + shareId;
}

type Pipeline = (commands: (string | number)[][]) => Promise<unknown[] | undefined>;

export type FreshHtmlDeps = {
  pipeline?: Pipeline;
  now?: () => number;
  lockCovers?: (pathname: string) => Promise<boolean>;
  /** Whether a signed-out visitor sees the trip (Next records an open only then). Miss path only. */
  shareAvailable?: (shareId: string) => Promise<boolean>;
  recordOpen?: (shareId: string, ownerEmail: string) => Promise<unknown>;
  assets?: { fetch(request: Request): Promise<Response> };
  /** Return null on a miss instead of rendering, so the caller can render once. */
  hitOnly?: boolean;
};

export type FreshHtmlTarget = {
  kind: "front" | "share";
  path: string;
  search: string;
  shareId: string;
  locale: string;
};

type Entry = { fp: string; at: number; status: number; headers: [string, string][]; body: string; open?: boolean };

export function privateRequest(request: Request): boolean {
  if (request.headers.get("authorization")) return true;
  return PRIVATE_COOKIE.test(request.headers.get("cookie") ?? "");
}

function langCookie(cookie: string | null): string {
  for (const part of (cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim().toLowerCase();
    if (name === "wg_lang" || name === "wg-lang" || name === "next_locale" || name === "lang") {
      const value = part.slice(i + 1).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 16);
      if (value) return value;
    }
  }
  return "";
}

function primaryAcceptLang(header: string | null): string {
  const first = (header ?? "").split(",")[0]?.split(";")[0]?.trim().toLowerCase() ?? "";
  return (first.split("-")[0] ?? "").replace(/[^a-z]/g, "").slice(0, 8);
}

function fromSiteArchive(request: Request, url: URL, host: string): boolean {
  const referer = request.headers.get("referer");
  if (!referer) return false;
  try {
    const from = new URL(referer);
    if (from.host.toLowerCase() !== host.toLowerCase()) return false;
    return from.pathname === "/site" || from.pathname.startsWith("/site/");
  } catch {
    return false;
  }
}

/** Which page this is, or null when the request must go to the app untouched. */
export function freshHtmlTarget(request: Request): FreshHtmlTarget | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (privateRequest(request)) return null;
  const h = request.headers;
  for (const name of ["rsc", "next-router-prefetch", "next-router-state-tree", "next-router-segment-prefetch", "x-edge-cache-refresh", "x-forwarded-host", "x-middleware-subrequest"]) {
    if (h.get(name)) return null;
  }
  const accept = h.get("accept") ?? "";
  if (accept && !accept.includes("text/html") && !accept.includes("*/*")) return null;
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  const host = h.get("host") ?? url.host;
  if (!hostMayUsePrerendered(host)) return null;
  if (brandFromRequestHeaders({ get: (name: string) => (name === "host" ? host : h.get(name)) }) !== "itineraries") return null;
  if (fromSiteArchive(request, url, host)) return null;
  const params = [...url.searchParams.entries()];
  let lang = "";
  if (params.length > 1) return null;
  if (params.length === 1) {
    const [key, value] = params[0];
    if (key !== "lang" || !LANGS.has(value)) return null;
    lang = value;
  }
  // Only the exact spelling, so the key is the address the app rendered.
  const search = lang ? "?lang=" + lang : "";
  if (url.search !== search) return null;
  const path = url.pathname;
  let kind: FreshHtmlTarget["kind"];
  let shareId = "";
  if (FRONT_PATHS.has(path)) {
    if (path === "/book" && lang) return null;
    kind = "front";
  } else {
    const share = /^\/i\/([A-Za-z0-9_-]{6,128})$/.exec(path);
    if (!share) return null;
    kind = "share";
    shareId = share[1];
  }
  const device = /Mobi|Android/i.test(h.get("user-agent") ?? "") ? "m" : "d";
  const locale = [langCookie(h.get("cookie")), primaryAcceptLang(h.get("accept-language")), device].join("~");
  return { kind, path, search, shareId, locale };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Per stored value, its SHA-1, or "-" when absent. */
export const DIGEST_SCRIPT =
  "local r = {} for i, k in ipairs(KEYS) do local v = redis.call('GET', k) if v then r[i] = redis.sha1hex(v) else r[i] = '-' end end return r";

let scriptsWork: boolean | null = null;

/** Tests only. */
export function forgetFreshHtmlMode(): void {
  scriptsWork = null;
  inflight.clear();
}

/**
 * A fingerprint of the stored values, plus the results of the extra commands
 * sent in the same round trip. Null on any store error (fail closed).
 */
export async function readFingerprint(
  pipeline: Pipeline,
  keys: string[],
  extra: (string | number)[][],
): Promise<{ fingerprint: string; extra: unknown[] } | null> {
  if (scriptsWork !== false) {
    const rows = await pipeline([["EVAL", DIGEST_SCRIPT, keys.length, ...keys], ...extra]);
    if (!rows) return null;
    const digests = rows[0];
    if (Array.isArray(digests) && digests.length === keys.length && digests.every((d) => typeof d === "string")) {
      scriptsWork = true;
      return { fingerprint: "s:" + keys.map((k, i) => k + "=" + digests[i]).join("|"), extra: rows.slice(1) };
    }
    if (scriptsWork === true) return null;
    scriptsWork = false;
  }
  const rows = await pipeline([...keys.map((k) => ["GET", k]), ...extra]);
  if (!rows) return null;
  const values = rows.slice(0, keys.length);
  if (values.some((v) => v !== null && typeof v !== "string")) return null;
  const parts = await Promise.all(values.map((v) => (v === null ? Promise.resolve("-") : sha256(v as string))));
  return { fingerprint: "g:" + keys.map((k, i) => k + "=" + parts[i]).join("|"), extra: rows.slice(keys.length) };
}

function parseEntry(raw: unknown): Entry | null {
  if (typeof raw !== "string") return null;
  try {
    const entry = JSON.parse(raw) as Entry;
    if (!entry || typeof entry.fp !== "string" || typeof entry.body !== "string" || !Array.isArray(entry.headers)) return null;
    return entry;
  } catch {
    return null;
  }
}

function privateHeaders(source: Iterable<[string, string]>, status: string): Headers {
  const headers = new Headers();
  for (const [name, value] of source) {
    if (name.toLowerCase() === "set-cookie") continue;
    headers.append(name, value);
  }
  const cc = headers.get("cache-control") ?? "";
  if (!cc.includes("private") || !cc.includes("no-store")) headers.set("cache-control", "private, no-cache, no-store, max-age=0, must-revalidate");
  headers.set(FRESH_HTML_HEADER, status);
  return headers;
}

type Rendered = { response: Response; body: string | null; cacheable: boolean };
const inflight = new Map<string, Promise<{ rendered: Rendered; failed: boolean }>>();

async function renderOnce(render: () => Promise<Response>): Promise<Rendered> {
  const response = await render();
  const type = response.headers.get("content-type") ?? "";
  const setsCookie = response.headers.has("set-cookie") || (typeof response.headers.getSetCookie === "function" && response.headers.getSetCookie().length > 0);
  if (response.status !== 200 || !type.includes("text/html") || setsCookie) return { response, body: null, cacheable: false };
  const body = await response.text();
  return { response, body, cacheable: body.length <= MAX_BODY_CHARS };
}

async function defaultShareAvailable(shareId: string): Promise<boolean> {
  const [{ readShareState }, { readShareExpiry, shareExpiryPassed }] = await Promise.all([import("./signed-out-page-cache"), import("./share-expiry")]);
  const [state, until] = await Promise.all([readShareState(shareId, "share"), readShareExpiry(shareId)]);
  return Boolean(state) && !shareExpiryPassed(until);
}

async function defaultRecordOpen(shareId: string, ownerEmail: string): Promise<unknown> {
  const { recordTripShareOpenThin } = await import("./trip-app-cache");
  return recordTripShareOpenThin({ route: { shareId }, ownerEmail, viewerEmail: null, viewerRecord: null, ownerRecord: null } as never);
}


type EdgeCache = {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
};

function edgeCache(): EdgeCache | undefined {
  return (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
}

async function renderTracked(render: () => Promise<Response>): Promise<{ rendered: Rendered; failed: boolean }> {
  let failed = false;
  const rendered = await withStoreReadHealth(async () => {
    const out = await renderOnce(render);
    failed = storeReadFailed();
    return out;
  });
  return { rendered, failed };
}

/** Store error: answer from the app, do not keep the page, and do not fall through to the old cache. */
async function renderWithoutKeeping(request: Request, render: () => Promise<Response>): Promise<Response> {
  if (request.method === "HEAD") return render();
  const response = await render();
  const out = new Response(response.body, response);
  out.headers.set(FRESH_HTML_HEADER, "bypass");
  return out;
}

async function serveFromEdgeCache(
  request: Request,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  render: () => Promise<Response>,
  version: string,
  target: FreshHtmlTarget,
  assets?: { fetch(request: Request): Promise<Response> },
): Promise<Response | null> {
  const cache = edgeCache();
  const day = new Date().toISOString().slice(0, 10);
  let buildId = version;
  if (assets) {
    const { loadPrerenderedManifest } = await import("./prerendered-front");
    const manifest = await loadPrerenderedManifest(assets, new URL(request.url).origin).catch(() => null);
    if (manifest?.buildId) buildId = manifest.buildId;
  }
  const key = "https://fresh-html.whiteglove.internal/" + (await sha256(["nostore", target.kind, target.path, target.search, target.shareId, target.locale, buildId, day].join("\n")));
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit && hit.status === 200) {
        const body = await hit.text();
        let stale = false;
        if (assets) {
          const paths = [...new Set([...body.matchAll(/\/_next\/static\/[^"'\s>]+\.(?:css|js)/g)].map((match) => match[0]))];
          for (const path of paths) {
            const asset = await assets.fetch(new Request(new URL(path, request.url)));
            if (!asset.ok) { stale = true; break; }
          }
        }
        if (!stale) {
          const headers = new Headers(hit.headers);
          headers.set(FRESH_HTML_HEADER, "hit");
          headers.set("cache-control", "private, no-cache, no-store, max-age=0, must-revalidate");
          return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
        }
      }
    } catch {
      /* render below */
    }
  }
  if (request.method === "HEAD") return null;
  const { rendered, failed } = await renderTracked(render);
  if (!rendered.cacheable || rendered.body === null || failed) {
    const out = new Response(rendered.body ?? rendered.response.body, rendered.response);
    out.headers.set(FRESH_HTML_HEADER, "bypass");
    return out;
  }
  const headers = privateHeaders(rendered.response.headers.entries(), "miss");
  if (cache) {
    const storedHeaders = new Headers(headers);
    storedHeaders.set("cache-control", "public, max-age=" + FRESH_HTML_TTL_S);
    const stored = new Response(rendered.body, { status: 200, headers: storedHeaders });
    ctx.waitUntil(cache.put(key, stored).catch(() => undefined));
  }
  return new Response(rendered.body, { status: 200, headers });
}


async function readCachedBody(entryKey: string): Promise<string | null> {
  const cache = edgeCache();
  if (!cache) return null;
  try {
    const hit = await cache.match("https://fresh-html.whiteglove.internal/body/" + entryKey);
    if (!hit) return null;
    return await hit.text();
  } catch {
    return null;
  }
}

async function writeCachedBody(entryKey: string, body: string, headers: [string, string][]): Promise<boolean> {
  const cache = edgeCache();
  if (!cache) return false;
  try {
    const storedHeaders = new Headers(headers);
    storedHeaders.set("cache-control", "public, max-age=31536000");
    await cache.put("https://fresh-html.whiteglove.internal/body/" + entryKey, new Response(body, { status: 200, headers: storedHeaders }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Serve the page from the shared store when it is provably current, render
 * it through the app otherwise. Null: not handled here (the caller goes on).
 */
export async function serveFreshHtml(
  request: Request,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  render: () => Promise<Response>,
  version: string,
  deps: FreshHtmlDeps = {},
): Promise<Response | null> {
  const target = freshHtmlTarget(request);
  if (!target) return null;
  if (await (deps.lockCovers ?? lockCovers)(target.path).catch(() => true)) return null;
  // Preview deployments have no Upstash secrets. The old signed-out cache still
  // answers from the Cache API, which is why those pages kept
  // x-wg-signed-out-cache and never x-wg-fresh-html. When no store is
  // configured, reuse this deploy's own render from the Cache API instead of
  // falling through. A configured store that errors still fails closed.
  if (!deps.pipeline && !redisConfig()) {
    if (deps.hitOnly) return null;
    return serveFromEdgeCache(request, ctx, render, version, target, deps.assets);
  }
  const pipeline = deps.pipeline ?? (redisPipeline as Pipeline);
  const nowMs = deps.now ? deps.now() : Date.now();
  const day = new Date(nowMs).toISOString().slice(0, 10);
  // Shares stay reusable while their fingerprint is unchanged. No 15-minute or
  // daily expiry. The share key includes this build's id, so a release never
  // keeps serving share HTML rendered by an earlier build. Public pages also
  // key on the deploy and the UTC day, because the planner prints today's date.
  let buildId = version;
  if (deps.assets) {
    const { loadPrerenderedManifest } = await import("./prerendered-front");
    const manifest = await loadPrerenderedManifest(deps.assets, new URL(request.url).origin).catch(() => null);
    if (manifest?.buildId) buildId = manifest.buildId;
  }
  const entryKey = FRESH_HTML_PREFIX + (await sha256(
    target.kind === "share"
      ? [target.kind, target.path, target.search, target.shareId, target.locale, version, buildId].join("\n")
      : [target.kind, target.path, target.search, target.shareId, target.locale, version, buildId, day].join("\n"),
  ));

  let keys = SITE_DEPENDENCIES;
  let ownerEmail = "";
  if (target.kind === "share") {
    const first = await pipeline([["GET", shareKey(target.shareId)]]);
    if (!first) return deps.hitOnly ? null : renderWithoutKeeping(request, render);
    const raw = first[0];
    if (raw !== null && typeof raw !== "string") return null;
    if (typeof raw === "string") {
      let share: { ownerEmail?: unknown; kind?: unknown };
      try { share = JSON.parse(raw); } catch { return null; }
      if (share?.kind === "self") return null;
      if (typeof share?.ownerEmail === "string" && share.ownerEmail) ownerEmail = share.ownerEmail;
    }
    const owner = ownerEmail ? normalizeId(ownerEmail) : "";
    keys = [
      shareKey(target.shareId),
      shareExpiryKey(target.shareId),
      ...(owner ? [accountKey(owner), dataKey(owner)] : [travelerShareKey(target.shareId)]),
      ...SITE_DEPENDENCIES,
    ];
  }

  const read = await readFingerprint(pipeline, keys, [["GET", entryKey]]);
  if (!read) return deps.hitOnly ? null : renderWithoutKeeping(request, render);
  const fp = await sha256([(target.kind === "share" ? buildId : version), (target.kind === "share" ? "" : day), target.kind, read.fingerprint].join("\n"));
  const entry = parseEntry(read.extra[0]);
  const freshEnough = Boolean(entry) && (target.kind === "share" || (nowMs >= entry!.at && nowMs - entry!.at <= FRESH_HTML_TTL_S * 1000));
  if (entry && entry.fp === fp && entry.status === 200 && freshEnough) {
    const body = entry.body || await readCachedBody(entryKey);
    let assetsGone = false;
    if (body && deps.assets) {
      const paths = [...new Set([...body.matchAll(/\/_next\/static\/[^"'\s>]+\.(?:css|js)/g)].map((match) => match[0].replace(/\\$/, "")))];
      for (const path of paths) {
        const asset = await deps.assets.fetch(new Request(new URL(path, request.url)));
        if (!asset.ok) { assetsGone = true; break; }
      }
    }
    if (body && !assetsGone) {
    if (entry.open && ownerEmail && request.method === "GET") {
      ctx.waitUntil(Promise.resolve().then(() => (deps.recordOpen ?? defaultRecordOpen)(target.shareId, ownerEmail)).catch(() => undefined));
    }
      return new Response(request.method === "HEAD" ? null : body, { status: 200, headers: privateHeaders(entry.headers, "hit") });
    }
  }
  if (deps.hitOnly) return null;
  // A HEAD is never worth a render here; the app answers it as before.
  if (request.method === "HEAD") return null;

  // Build-time shells for signed-out itinerary, follow-flight and show-card.
  const serveBuildShells = true;
  if (serveBuildShells && target.kind === "front" && target.path !== "/book" && deps.assets) {
    try {
      const { readShell, readShellHeaders } = await import("./shell-assets");
      const origin = new URL(request.url).origin;
      const shell = await readShell(deps.assets, origin, target.path, target.search);
      const headers = shell ? await readShellHeaders(deps.assets, origin, target.path, target.search) : null;
      let filled = shell;
      if (shell && target.path === "/itinerary") {
        const { fillShell } = await import("./public-shell");
        filled = await fillShell(shell, target.path, target.search, day);
      }
      if (filled && target.path === "/save-booking") {
        // The build snapshot splits the flight payload across script tags.
        // The deployed Next render writes one payload, and ends with a newline
        // before </body>. Join the snapshot the same way so the bytes match.
        filled = filled.replace(/"\]\)<\/script><script>self\.__next_f\.push\(\[1,"/g, "");
        filled = filled.replace("</script></body>", "</script>\n</body>");
      }
      if (filled && headers) {
        // Keep the shell body in the store so a repeat hit does not wait on the Cache API.
        const stored: Entry = { fp, at: nowMs, status: 200, headers, body: filled, open: false };
        ctx.waitUntil(pipeline([["SET", entryKey, JSON.stringify(stored), "EX", FRESH_HTML_TTL_S]]).then(() => undefined).catch(() => undefined));
        return new Response(filled, { status: 200, headers: privateHeaders(headers, "miss") });
      }
    } catch {
      /* Next renders instead */
    }
  }

  const flightKey = entryKey + ":" + fp;
  let work = inflight.get(flightKey);
  const shared = Boolean(work);
  if (!work) {
    work = renderTracked(render).finally(() => inflight.delete(flightKey));
    inflight.set(flightKey, work);
  }
  const tracked = await work;
  const rendered = tracked.rendered;
  const storeFailed = tracked.failed;
  if (!rendered.cacheable || rendered.body === null || storeFailed) {
    if (shared) return render();
    const out = new Response(rendered.body ?? rendered.response.body, rendered.response);
    out.headers.set(FRESH_HTML_HEADER, "bypass");
    return out;
  }
  if (!shared) {
    const body = rendered.body;
    const headers = [...rendered.response.headers.entries()].filter(([name]) => name.toLowerCase() !== "set-cookie");
    const keep = (async () => {
        const open = target.kind === "share" && ownerEmail ? await (deps.shareAvailable ?? defaultShareAvailable)(target.shareId).catch(() => false) : false;
        const kept = await writeCachedBody(entryKey, body, headers);
        const stored: Entry = { fp, at: nowMs, status: 200, headers, body: kept ? "" : body, open };
        const ttl = target.kind === "share" ? [] : ["EX", FRESH_HTML_TTL_S];
        await pipeline([["SET", entryKey, JSON.stringify(stored), ...ttl]]);
        if (target.kind === "share") await rememberShareVariant(target.shareId, request).catch(() => undefined);
      })().catch(() => undefined);
    if (request.headers.get(SHARE_REFRESH_HEADER) === "1") await keep;
    else ctx.waitUntil(keep);
  }
  return new Response(rendered.body, { status: 200, headers: privateHeaders(rendered.response.headers.entries(), shared ? "coalesced" : "miss") });
}
