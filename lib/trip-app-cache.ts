/**
 * Authenticated per-traveler HTML cache for the trip app (/t/<door>/app and
 * /i/<share>/app), checked in the Worker before loading Next (free plan: 10 ms
 * CPU limit).
 *
 * WHY. Full SSR of the trip companion app takes 313-504 ms of CPU on
 * production because it starts Next, loads the itinerary/zmanim bundle and
 * renders the full React tree on every visit. Returning a traveler's own
 * previously rendered HTML from Cloudflare's edge Cache API after verifying
 * their session and trip freshness directly against Upstash Redis takes ~2-5 ms
 * of CPU and never starts Next on a hit.
 *
 * HARD SAFETY GUARANTEES:
 * 1. ISOLATION. Every request is authenticated and authorized server-side
 *    before any cache lookup (same session HMAC, door-code grant, share-link,
 *    and traveler/owner rules as app/t/[shareId]/app and app/i/[shareId]/app).
 *    Signed-out, unauthorized, revoked, or non-private-invite advisor trips
 *    never hit this cache. Cache keys are SHA-256 hashes over deploy version,
 *    route, shareId, lang, screen, principal (viewer email/name, code holder
 *    id/cv/name, organizer flag) and full trip state — stored under an
 *    internal URL, never served with public Cache-Control.
 * 2. TIME & DATE. Each cached entry records the trip's IANA time zone, the
 *    calendar day ("YYYY-MM-DD") it was rendered for, and the rendered
 *    syncedAt ISO timestamp. On a hit, if today in the trip's time zone has
 *    rolled over, the entry is treated as a miss so countdowns, "today"
 *    highlighting and zmanim re-render fresh. syncedAt (and LocalTime's hidden
 *    UTC placeholder) is patched to the current time on every hit.
 * 3. SIDE EFFECTS. View logging (noteShareOpened / recordShareOpen) still runs
 *    on every cache hit via ctx.waitUntil, skipping the owner and active staff
 *    with the exact same rule as lib/share-open-recorder.ts. Non-private-invite
 *    /t trips (which run checkTripFlightStatus and read advisor brand/plan/
 *    payment) bypass this cache and go straight to Next.
 * 4. FRESHNESS. The cache key hashes AccountData.updatedAt, trip.updatedAt,
 *    travelerPublication.updatedAt, alerts, traveler shares/wallet/form
 *    assignments, traveler metadata, owner/viewer names and app prefs
 *    (kosherFeatures). In addition, hits verify D1 `revalidations` tags
 *    (planner-assumptions, border-crossings, db-content) against storedAt; any
 *    newer tag or D1 read error forces a miss and falls back to Next.
 *
 * THIN IMPORTS ONLY. This file is imported by cloudflare-worker.ts before Next
 * is loaded. It must never import lib/account-store.ts, data/itinerary.ts,
 * data/sample-itinerary.ts, kosher-zmanim, tz-lookup, or Next.
 */

import {
  accountCookieName,
  getAccountData,
  getAccountRecord,
  normalizeId,
  readJson,
  readSessionEmail,
  shareKey,
  travelerShareKey,
  withTrips,
  writeJson,
} from "./account-core";
import { getAppPrefs } from "./app-prefs-store";
import { brandFromRequestHeaders } from "./site-brand-core";
import { identityKey } from "./identity";
import {
  cacheKey,
  hostMayUsePrerendered,
  loadPrerenderedManifest,
  lockCovers,
  PRERENDERED_TAG_CHECK_MS,
  type PrerenderedEnv,
} from "./prerendered-front";
import { accepting, withOpen, type ShareOpens } from "./share-opens";
import { readTeam } from "../data/team";
import {
  travelerCodesEnabled,
  webTravelerForDoor,
  webTravelers,
  } from "./traveler-identity";
import { todayInTimeZone } from "./zmanim-core";


async function sharingFingerprint(ownerEmail: string, tripId: string): Promise<string> {
  const group = await sha256Hex(JSON.stringify([identityKey(ownerEmail), tripId]));
  const raw = await readJson<unknown>("wgi:trip-sharing:" + group).catch(() => undefined);
  return raw === undefined ? "" : JSON.stringify(raw);
}

export const TRIP_CACHE_SCHEMA = "trip-shell-v2";
export const TRIP_CACHE_MAX_AGE_SECONDS = 21_600; // 6 hours max; day rollover & edits invalidate immediately
export const TRIP_CACHE_TAGS = ["planner-assumptions", "border-crossings", "db-content"] as const;
const SAMPLE_TRIP_CODE = "12345678";
const SHARE_SHAPE = /^[A-Za-z0-9_-]{6,128}$/;

export const TRIP_CACHE_STORED_AT_HEADER = "x-wg-trip-stored-at";
export const TRIP_CACHE_TZ_HEADER = "x-wg-trip-tz";
export const TRIP_CACHE_TODAY_HEADER = "x-wg-trip-today";
export const TRIP_CACHE_SYNCED_AT_HEADER = "x-wg-trip-synced-at";
export const TRIP_CACHE_STATUS_HEADER = "x-wg-trip-cache";

type TripLang = "en" | "es" | "he";
type TripScreen = "" | "alerts" | "messages";
type TripRouteKind = "t" | "i";

type ShareRecord = { ownerEmail: string; kind?: "self" | "client" };
type TravelerShareRecord = {
  ownerEmail: string;
  tripId: string;
  travelerId: string;
  invitedEmail?: string;
  personal?: boolean;
};

export type AccountRecord = NonNullable<Awaited<ReturnType<typeof getAccountRecord>>>;
type SavedTrip = ReturnType<typeof withTrips>["trips"][number];

type TripAppRoute = {
  kind: TripRouteKind;
  shareId: string;
  lang: TripLang;
  screen: TripScreen;
};

export type TripAppCachePlan = {
  route: TripAppRoute;
  cacheKeyUrl: string;
  ownerEmail: string;
  viewerEmail: string | null;
  viewerRecord: AccountRecord | null;
  ownerRecord: AccountRecord | null;
};

type EdgeCache = {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
};

type D1Like = NonNullable<PrerenderedEnv["NEXT_TAG_CACHE_D1"]>;

/** Parse a Cookie header into a Map without touching lib/cookie-header.ts. */
export function parseCookieHeader(header: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name || out.has(name)) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      out.set(name, decodeURIComponent(raw));
    } catch {
      out.set(name, raw);
    }
  }
  return out;
}

/** Match an eligible GET HTML trip app request, or return null to bypass. */
export function parseTripAppRoute(request: { method: string; url: string; headers: { get(name: string): string | null } }): TripAppRoute | null {
  if (request.method !== "GET") return null;
  const headers = request.headers;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (!hostMayUsePrerendered(headers.get("host") ?? url.host)) return null;
  if (brandFromRequestHeaders(headers) !== "itineraries") return null;
  if (headers.get("rsc") || url.searchParams.has("_rsc")) return null;

  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const match = /^\/(t|i)\/([^/]+)\/app$/.exec(path);
  if (!match) return null;
  const kind = match[1] as TripRouteKind;
  const shareId = decodeURIComponent(match[2]);
  if (!SHARE_SHAPE.test(shareId) || shareId === SAMPLE_TRIP_CODE) return null;

  let lang: TripLang = "en";
  let screen: TripScreen = "";
  let seenLang = false;
  let seenScreen = false;
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "lang" && !seenLang && (value === "en" || value === "es" || value === "he")) {
      lang = value;
      seenLang = true;
    } else if (key === "screen" && !seenScreen && (value === "alerts" || value === "messages")) {
      screen = value;
      seenScreen = true;
    } else {
      return null;
    }
  }
  return { kind, shareId, lang, screen };
}

/** SHA-256 hex digest using Web Crypto (hardware-accelerated in Workers & Node). */
async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Same UTC placeholder LocalTime.tsx renders before browser hydration (local=false). */
export function formatUtcSyncShort(iso: string, lang: TripLang): string {
  const d = new Date(/(?:Z|[+-]\d\d:?\d\d)$/i.test(iso) || !/T/.test(iso) ? iso : iso + "Z");
  if (Number.isNaN(d.getTime())) return "";
  const locale = lang === "he" ? "he-IL" : lang === "es" ? "es-ES" : "en-US";
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(lang === "en" ? { hour12: true } : {}),
    timeZone: "UTC",
  }).format(d);
}

/** Extract tripTimeZone and syncedAt baked into Next's rendered trip HTML. */
export function extractTripMeta(html: string): { tripTimeZone: string; syncedAt: string } | null {
  const tzMatch = html.match(/\\?"tripTimeZone\\?":\\?"([A-Za-z0-9_/+.-]{1,64})\\?"/);
  const syncedMatch = html.match(/\\?"syncedAt\\?":\\?"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)\\?"/);
  if (!tzMatch || !syncedMatch) return null;
  const tripTimeZone = tzMatch[1];
  const syncedAt = syncedMatch[1];
  // Verify the IANA time zone is valid in this runtime before trusting it.
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tripTimeZone }).format(new Date(syncedAt));
  } catch {
    return null;
  }
  return { tripTimeZone, syncedAt };
}

/**
 * Patch syncedAt in cached HTML to the current request's timestamp, including
 * LocalTime's hidden pre-hydration UTC placeholder so React 19 hydrates with
 * zero mismatch and never displays a stale sync time.
 */
export function patchSyncedAt(html: string, oldIso: string, newIso: string, lang: TripLang): string {
  if (!oldIso || oldIso === newIso) return html;
  let patched = html.replaceAll(oldIso, newIso);
  const oldPlaceholder = formatUtcSyncShort(oldIso, lang);
  const newPlaceholder = formatUtcSyncShort(newIso, lang);
  if (oldPlaceholder && newPlaceholder && oldPlaceholder !== newPlaceholder) {
    const escapedNewIso = newIso.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
    const escapedOldText = oldPlaceholder.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
    const tagRe = new RegExp(
      `(<time\\b[^>]*\\bdatetime="${escapedNewIso}"[^>]*>)${escapedOldText}(</time>)`,
      "gi",
    );
    patched = patched.replace(tagRe, `$1${newPlaceholder}$2`);
  }
  return patched;
}

function hasDetailsRequestForTraveler(trip: SavedTrip, travelerId: string): boolean {
  const assignments = (trip as { formTemplate?: { collection?: { assignments?: Record<string, unknown> } } }).formTemplate?.collection?.assignments;
  if (!assignments || typeof assignments !== "object") return false;
  return Boolean(assignments[travelerId]);
}

function alertsFingerprint(trip: SavedTrip): string {
  const alerts = trip.travelerPublication?.alerts ?? trip.alerts ?? [];
  return alerts.map((a: { id: string; acknowledged?: boolean }) => `${a.id}:${a.acknowledged ? 1 : 0}`).join(",");
}

/**
 * Authenticate the visitor and build a strict per-traveler cache plan.
 * Returns null whenever the request is signed out, unauthorized, revoked,
 * non-private-invite advisor trip, or otherwise ineligible for caching.
 */
export async function resolveTripAppCachePlan(
  request: { method: string; url: string; headers: { get(name: string): string | null } },
  deployVersion: string,
): Promise<TripAppCachePlan | null> {
  const route = parseTripAppRoute(request);
  if (!route) return null;

  const url = new URL(request.url);
  if (await lockCovers(url.pathname)) return null;

  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const cookieJar = {
    get: (name: string) => {
      const value = cookies.get(name);
      return value === undefined ? undefined : { value };
    },
    getAll: () => Array.from(cookies.entries(), ([name, value]) => ({ name, value })),
  };

  const viewerEmail = readSessionEmail(cookies.get(accountCookieName()));
  const codesOn = travelerCodesEnabled();

  if (route.kind === "t") {
    const codeHolder = codesOn ? await webTravelerForDoor(cookieJar, route.shareId).catch(() => null) : null;
    if (!viewerEmail && !codeHolder) return null;

    const rec = await readJson<TravelerShareRecord>(travelerShareKey(route.shareId));
    if (!rec?.ownerEmail || !rec.tripId || !rec.travelerId) return null;

    const viewer = viewerEmail ? normalizeId(viewerEmail) : "";
    const grantMatches = Boolean(
      codeHolder &&
        codeHolder.ownerEmail === rec.ownerEmail &&
        codeHolder.tripId === rec.tripId &&
        codeHolder.travelerId === rec.travelerId,
    );

    const accountAllowedByShare = Boolean(
      viewer && (!rec.invitedEmail || viewer === rec.ownerEmail || viewer === rec.invitedEmail),
    );
    if (!accountAllowedByShare && !grantMatches) return null;

    const [data, ownerRecord, prefs, viewerRecord] = await Promise.all([
      getAccountData(rec.ownerEmail),
      getAccountRecord(rec.ownerEmail),
      getAppPrefs(rec.ownerEmail),
      viewer ? getAccountRecord(viewer) : Promise.resolve(null),
    ]);

    const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
    const traveler = trip?.itinerary.travelers?.find((m) => m.id === rec.travelerId);
    if (!trip || !traveler || trip.travelerShares?.[traveler.id] !== route.shareId) return null;

    // Exact same authorization check as getSharedTraveler in lib/account-store.ts.
    let accountAuthorized = false;
    if (accountAllowedByShare) {
      if (rec.invitedEmail) {
        accountAuthorized = normalizeId(traveler.email ?? "") === rec.invitedEmail;
      } else {
        accountAuthorized = viewer === rec.ownerEmail || viewer === normalizeId(traveler.email ?? "");
      }
    }
    if (!accountAuthorized && !grantMatches) return null;

    const byCode = !accountAuthorized && grantMatches;
    const personal = Boolean(rec.invitedEmail || rec.personal || byCode);
    // Safety fence: non-private-invite advisor trips run checkTripFlightStatus
    // and read advisor brand/plan/payment on render, so let Next handle them.
    if (!personal) return null;

    const organizer = Boolean(personal && viewer && viewer === rec.ownerEmail);
    const hasDetails = hasDetailsRequestForTraveler(trip, traveler.id);

    const keyMaterial = JSON.stringify({
      s: TRIP_CACHE_SCHEMA,
      v: deployVersion || "dev",
      k: "t",
      shareId: route.shareId,
      lang: route.lang,
      screen: route.screen,
      codesOn: codesOn ? 1 : 0,
      viewer,
      viewerName: viewerRecord?.name ?? "",
      byCode: byCode ? 1 : 0,
      code: byCode && codeHolder ? `${codeHolder.participantId}:${codeHolder.familyId ?? ""}:${codeHolder.role}:${codeHolder.name}` : "",
      organizer: organizer ? 1 : 0,
      ownerEmail: rec.ownerEmail,
      ownerName: ownerRecord?.name ?? "",
      tripId: trip.id,
      dataUpdatedAt: data.updatedAt ?? "",
      tripUpdatedAt: trip.updatedAt ?? "",
      pubUpdatedAt: trip.travelerPublication?.updatedAt ?? "",
      shareRef: trip.travelerShares?.[traveler.id] ?? "",
      walletKey: trip.travelerWalletKeys?.[traveler.id] ?? "",
      hasDetails: hasDetails ? 1 : 0,
      travelerId: traveler.id,
      travelerName: traveler.name ?? "",
      travelerRole: traveler.participantRole ?? "",
      sharing: await sharingFingerprint(rec.ownerEmail, trip.id),
      travelerFamily: traveler.family ?? "",
      alerts: alertsFingerprint(trip),
      kosher: prefs.kosherFeatures ? 1 : 0,
      vapid: process.env.VAPID_PUBLIC_KEY ?? "",
    });
    const digest = await sha256Hex(keyMaterial);
    return {
      route,
      cacheKeyUrl: `https://trip-shell.internal/${digest}`,
      ownerEmail: rec.ownerEmail,
      viewerEmail: viewer || null,
      viewerRecord: viewerRecord ?? null,
      ownerRecord: ownerRecord ?? null,
    };
  }

  // /i/<shareId>/app — only signed-in visitors may use the trip shell cache.
  if (!viewerEmail) return null;
  const viewer = normalizeId(viewerEmail);
  const share = await readJson<ShareRecord>(shareKey(route.shareId));
  if (!share?.ownerEmail) return null;
  if (share.kind === "self" && viewer !== share.ownerEmail) return null;

  const [data, ownerRecord, viewerRecord] = await Promise.all([
    getAccountData(share.ownerEmail),
    getAccountRecord(share.ownerEmail),
    getAccountRecord(viewer),
  ]);
  const trip = withTrips(data).trips.find((t) => t.shareId === route.shareId);
  if (share.kind === "self" && !trip) return null;
  if (!trip) return null;

  const organizer = share.ownerEmail === viewer;
  if (codesOn && !organizer) {
    const grants = await webTravelers(cookieJar).catch(() => []);
    if (grants.some((g) => g.ownerEmail === share.ownerEmail && g.tripId === trip.id)) {
      // Next redirects this browser straight to its own /t/<door>/app.
      return null;
    }
  }

  const keyMaterial = JSON.stringify({
    s: TRIP_CACHE_SCHEMA,
    v: deployVersion || "dev",
    k: "i",
    shareId: route.shareId,
    lang: route.lang,
    screen: route.screen,
    codesOn: codesOn ? 1 : 0,
    viewer,
    viewerName: viewerRecord?.name ?? "",
    organizer: organizer ? 1 : 0,
    ownerEmail: share.ownerEmail,
    ownerName: ownerRecord?.name ?? "",
    tripId: trip.id,
    dataUpdatedAt: data.updatedAt ?? "",
    tripUpdatedAt: trip.updatedAt ?? "",
    pubUpdatedAt: trip.travelerPublication?.updatedAt ?? "",
    alerts: alertsFingerprint(trip),
    sharing: await sharingFingerprint(share.ownerEmail, trip.id),
  });
  const digest = await sha256Hex(keyMaterial);
  return {
    route,
    cacheKeyUrl: `https://trip-shell.internal/${digest}`,
    ownerEmail: share.ownerEmail,
    viewerEmail: viewer,
    viewerRecord: viewerRecord ?? null,
    ownerRecord: ownerRecord ?? null,
  };
}

type TagRow = { revalidatedAt: number; expire: number | null };
let tripTagMemory: { buildId: string; until: number; rows: Map<string, TagRow> } | null = null;

/** Tests only. */
export function forgetTripTagMemory() {
  tripTagMemory = null;
}

/**
 * Check OpenNext's D1 `revalidations` table for any admin/content tag change
 * newer than `storedAt`. Returns true (stale / bypass) on any change or read
 * error so admin edits never leave a stale trip shell.
 */
export async function tripTagsChangedSince(
  db: D1Like | undefined,
  buildId: string | null,
  storedAtMs: number,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!db) return false;
  if (!buildId) return true;
  if (!tripTagMemory || tripTagMemory.buildId !== buildId || tripTagMemory.until <= nowMs) {
    const keys = TRIP_CACHE_TAGS.map((tag) => cacheKey(buildId, tag));
    try {
      const rows = await db
        .prepare(`SELECT tag, revalidatedAt, expire FROM revalidations WHERE tag IN (${keys.map(() => "?").join(", ")})`)
        .bind(...keys)
        .raw();
      const map = new Map<string, TagRow>();
      for (const row of rows) {
        map.set(String(row[0]), {
          revalidatedAt: Number(row[1] ?? 0),
          expire: row[2] == null ? null : Number(row[2]),
        });
      }
      tripTagMemory = { buildId, until: nowMs + PRERENDERED_TAG_CHECK_MS, rows: map };
    } catch {
      return true;
    }
  }
  const rows = tripTagMemory.rows;
  return TRIP_CACHE_TAGS.some((tag) => {
    const row = rows.get(cacheKey(buildId, tag));
    if (!row) return false;
    if (row.expire != null) return row.expire <= nowMs && row.expire > storedAtMs;
    return row.revalidatedAt > storedAtMs;
  });
}

/**
 * Thin version of noteShareOpened + recordShareOpen for cache hits: skips the
 * trip owner and active staff on the owner's team, and otherwise updates
 * white-glove:share-opens:<shareId> in Upstash Redis.
 */
export async function recordTripShareOpenThin(plan: Pick<TripAppCachePlan, "route" | "ownerEmail" | "viewerEmail" | "viewerRecord" | "ownerRecord">, nowIso = new Date().toISOString()): Promise<boolean> {
  const { ownerEmail, viewerEmail, viewerRecord, ownerRecord } = plan;
  const shareId = plan.route.shareId;
  if (!shareId || !ownerEmail) return false;
  if (viewerEmail) {
    if (identityKey(viewerEmail) === identityKey(ownerEmail)) return false;
    const teamOwner = viewerRecord?.teamOwnerEmail ? normalizeId(viewerRecord.teamOwnerEmail) : "";
    if (teamOwner && identityKey(teamOwner) === identityKey(ownerEmail)) {
      const listedActive = readTeam(ownerRecord?.team).some((m) => m.email === viewerEmail && m.status === "active");
      if (listedActive) return false;
    }
  }
  const key = `white-glove:share-opens:${shareId}`;
  const existing = (await readJson<ShareOpens>(key)) ?? {};
  if (!accepting(existing)) return false;
  const next = withOpen(existing, nowIso);
  return writeJson(key, next);
}

/** Build the private response stored in Cloudflare's Cache API. */
export function buildStoredTripResponse(
  html: string,
  sourceHeaders: Headers,
  meta: { tripTimeZone: string; syncedAt: string; today: string },
  storedAtMs: number,
): Response {
  const headers = new Headers(sourceHeaders);
  headers.delete("set-cookie");
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", `public, max-age=${TRIP_CACHE_MAX_AGE_SECONDS}`);
  headers.set(TRIP_CACHE_STORED_AT_HEADER, String(storedAtMs));
  headers.set(TRIP_CACHE_TZ_HEADER, meta.tripTimeZone);
  headers.set(TRIP_CACHE_TODAY_HEADER, meta.today);
  headers.set(TRIP_CACHE_SYNCED_AT_HEADER, meta.syncedAt);
  return new Response(html, { status: 200, headers });
}

/** Build the visitor-facing response from a verified cache hit. */
export function buildVisitorTripResponse(hit: Response, patchedHtml: string): Response {
  const headers = new Headers(hit.headers);
  headers.delete(TRIP_CACHE_STORED_AT_HEADER);
  headers.delete(TRIP_CACHE_TZ_HEADER);
  headers.delete(TRIP_CACHE_TODAY_HEADER);
  headers.delete(TRIP_CACHE_SYNCED_AT_HEADER);
  headers.delete("set-cookie");
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "private, no-cache, no-store, max-age=0, must-revalidate");
  headers.set("vary", "Cookie");
  headers.set(TRIP_CACHE_STATUS_HEADER, "hit");
  return new Response(patchedHtml, { status: 200, headers });
}


const tripHtmlMemory = new Map<string, { storedAt: number; html: string }>();

async function readCachedTripHtml(cacheKeyUrl: string, storedAt: number, hit: Response) {
  const remembered = tripHtmlMemory.get(cacheKeyUrl);
  if (remembered && remembered.storedAt === storedAt) return remembered.html;
  const html = await hit.text();
  if (tripHtmlMemory.size > 12) tripHtmlMemory.clear();
  tripHtmlMemory.set(cacheKeyUrl, { storedAt, html });
  return html;
}

/**
 * Try to serve an authenticated trip app HTML request from Cloudflare's edge
 * Cache API, or fall back to `renderFromApp` and store a cacheable 200 HTML
 * copy under the traveler's strict SHA-256 key.
 */
export async function handleTripAppCache(
  request: Request,
  env: PrerenderedEnv & { CF_VERSION_METADATA?: { id?: string } },
  ctx: { waitUntil(promise: Promise<unknown>): void },
  renderFromApp: () => Promise<Response>,
  opts?: { cache?: EdgeCache; now?: () => Date },
): Promise<Response | null> {
  const cache = opts?.cache ?? (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default;
  if (!cache) return null;

  let plan: TripAppCachePlan | null;
  try {
    plan = await resolveTripAppCachePlan(request, env.CF_VERSION_METADATA?.id ?? "");
  } catch {
    return null;
  }
  if (!plan) return null;

  const now = opts?.now ? opts.now() : new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  try {
    const hit = await cache.match(plan.cacheKeyUrl);
    if (hit && hit.status === 200) {
      const storedAt = Number(hit.headers.get(TRIP_CACHE_STORED_AT_HEADER) ?? "");
      const tz = hit.headers.get(TRIP_CACHE_TZ_HEADER) ?? "";
      const cachedToday = hit.headers.get(TRIP_CACHE_TODAY_HEADER) ?? "";
      const cachedSyncedAt = hit.headers.get(TRIP_CACHE_SYNCED_AT_HEADER) ?? "";
      const ageSec = (nowMs - storedAt) / 1000;
      if (
        Number.isFinite(storedAt) &&
        ageSec >= 0 &&
        ageSec <= TRIP_CACHE_MAX_AGE_SECONDS &&
        tz &&
        cachedToday &&
        cachedSyncedAt &&
        todayInTimeZone(tz, now) === cachedToday
      ) {
        let tagsStale = false;
        if (env.NEXT_TAG_CACHE_D1) {
          const manifest = await loadPrerenderedManifest(env.ASSETS, new URL(request.url).origin);
          tagsStale = await tripTagsChangedSince(env.NEXT_TAG_CACHE_D1, manifest?.buildId ?? null, storedAt, nowMs);
        }
        if (!tagsStale) {
          const rawHtml = await readCachedTripHtml(plan.cacheKeyUrl, storedAt, hit);
          const assetPaths = [...new Set([...rawHtml.matchAll(/\/_next\/static\/[^"'\s>]+\.(?:css|js)/g)].map((match) => match[0]))];
          let assetsMissing = false;
          if (env.ASSETS) {
            for (const path of assetPaths) {
              const asset = await env.ASSETS.fetch(new Request(new URL(path, request.url)));
              if (!asset.ok) { assetsMissing = true; break; }
            }
          }
          if (assetsMissing) throw new Error("stale trip assets");
          const patched = patchSyncedAt(rawHtml, cachedSyncedAt, nowIso, plan.route.lang);
          ctx.waitUntil(recordTripShareOpenThin(plan, nowIso).catch(() => undefined));
          return buildVisitorTripResponse(hit, patched);
        }
      }
    }
  } catch {
    /* a cache read failure is simply a miss */
  }

  const response = await renderFromApp();
  const contentType = response.headers.get("content-type") ?? "";
  if (response.status === 200 && contentType.includes("text/html") && !response.headers.has("set-cookie")) {
    const html = await response.text();
    const meta = extractTripMeta(html);
    if (meta) {
      const today = todayInTimeZone(meta.tripTimeZone, new Date(meta.syncedAt));
      const stored = buildStoredTripResponse(html, response.headers, { ...meta, today }, nowMs);
      ctx.waitUntil(cache.put(plan.cacheKeyUrl, stored).catch(() => undefined));
    }
    const headers = new Headers(response.headers);
    headers.set(TRIP_CACHE_STATUS_HEADER, "miss");
    addVaryCookie(headers);
    return new Response(html, { status: 200, headers });
  }
  return withTripVary(response);
}

/** Add Cookie to Vary, keeping whatever Next already varies on (#568 N1). */
export function addVaryCookie(headers: Headers): void {
  const vary = headers.get("vary");
  if (!vary) { headers.set("vary", "Cookie"); return; }
  if (vary.trim() === "*") return;
  const parts = vary.split(",").map((part) => part.trim().toLowerCase());
  if (!parts.includes("cookie")) headers.set("vary", vary + ", Cookie");
}

const TRIP_APP_PATH = /^\/(?:i|t)\/[A-Za-z0-9_-]+\/app\/?$/;

/**
 * A trip app answer that did not come from the cache (a bypass, a redirect,
 * an error) also says Vary: Cookie, like hits and misses (#568 N1).
 */
export function withTripVary(response: Response, pathname?: string): Response {
  if (pathname !== undefined && !TRIP_APP_PATH.test(pathname)) return response;
  const headers = new Headers(response.headers);
  addVaryCookie(headers);
  const out = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  return out;
}
