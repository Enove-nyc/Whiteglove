/**
 * POST /api/quick-add/parse and GET /api/places/search, for app 2.1.0 AI quick
 * add and the website's quick-add sheet. Contract: server-spec-quick-add.md.
 *
 * Written on plain Request/Response so the Worker answers both routes itself,
 * without starting Next (lib/light-api.ts, free plan: 10 ms of CPU). The Next
 * route files call the same functions, for hosts the Worker leaves to the app.
 *
 * The Gemini key is the existing GEMINI_API_KEY secret (Ask AI uses it too).
 * It never leaves the Worker.
 */
import { quickAddCaller, bearerOf } from "./quick-add-auth";
import { geocodePlacePro, resolveProGemini } from "./pro-paid-hooks";
import { countAiRead, takeNominatimSlot } from "./quick-add-limits";
import { BLOCKED_REGIONS } from "./quick-add/eligibility";
import { quickAddPrompt, QUICK_ADD_SCHEMA } from "./quick-add/prompt";
import { validateDraft, jsonFromText } from "./quick-add/validate";
import type { ParseCtx } from "./quick-add/local-parse";

export const QUICK_ADD_PATHS = new Set(["/api/quick-add/parse", "/api/places/search"]);
export const DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_NOMINATIM = "https://nominatim.openstreetmap.org/search";
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
const UPSTREAM_TIMEOUT_MS = 10_000;
const MAX_TEXT = 300;

type Code =
  | "bad_request" | "unauthorized" | "forbidden" | "not_eligible" | "too_long" | "cannot_parse"
  | "rate_limited" | "quota_exceeded" | "not_enabled" | "upstream_failed" | "upstream_timeout";

const MESSAGES: Record<Code, string> = {
  bad_request: "That request could not be read.",
  unauthorized: "Sign in to this trip to use this.",
  forbidden: "This sign-in is for a different trip.",
  not_eligible: "AI isn't offered here.",
  too_long: "That note is too long.",
  cannot_parse: "AI couldn't read that.",
  rate_limited: "Busy right now. Try again in a moment.",
  quota_exceeded: "AI is busy right now.",
  not_enabled: "AI isn't available yet.",
  upstream_failed: "That didn't work. Please try again.",
  upstream_timeout: "That took too long. Please try again.",
};

function reply(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });
}
function fail(status: number, code: Code, extra: Record<string, string> = {}): Response {
  return reply({ error: code, message: MESSAGES[code] }, status, extra);
}

/** A browser on another site can't post with the traveler's cookies. The app sends no Origin. */
function sameOriginOk(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin || bearerOf(request)) return true;
  try { return new URL(origin).host === (request.headers.get("host") ?? new URL(request.url).host); } catch { return false; }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (d: unknown): d is string => typeof d === "string" && DATE.test(d) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
function zoneOk(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
}

/** §3: 18+ and every known region signal outside the EU/EEA, the UK and Switzerland; no known signal means no AI. */
export function aiEligible(eligibility: unknown, cfCountry: string | null | undefined): boolean {
  const e = (eligibility ?? {}) as { ageConfirmed18?: unknown; deviceRegion?: unknown; simCountry?: unknown };
  if (e.ageConfirmed18 !== true) return false;
  const unknown = new Set(["", "XX", "T1", "ZZ", "EU"]);
  const norm = (v: unknown) => { const s = typeof v === "string" ? v.trim().toUpperCase() : ""; return /^[A-Z]{2}$/.test(s) && !unknown.has(s) ? s : null; };
  const known = [norm(e.deviceRegion), norm(e.simCountry), norm(cfCountry)].filter((v): v is string => !!v);
  return known.length > 0 && known.every((c) => !BLOCKED_REGIONS.has(c));
}

function countryOf(request: Request): string | null {
  const cf = (request as Request & { cf?: { country?: string } }).cf?.country;
  return cf ?? request.headers.get("cf-ipcountry");
}

function geminiKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || null;
}
const modelName = () => DEFAULT_MODEL;

async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try { return await run(controller.signal); } finally { clearTimeout(timer); }
}
const isAbort = (e: unknown) => !!e && typeof e === "object" && ((e as { name?: string }).name === "AbortError" || (e as { name?: string }).name === "TimeoutError");

/** Retry delay Google sent with a 429, in seconds. */
function googleRetryAfter(response: Response, body: unknown): string | null {
  const header = response.headers.get("retry-after");
  if (header && /^\d+$/.test(header)) return header;
  const details = (body as { error?: { details?: { retryDelay?: string }[] } } | null)?.error?.details ?? [];
  for (const d of details) {
    const m = /^(\d+(?:\.\d+)?)s$/.exec(d?.retryDelay ?? "");
    if (m) return String(Math.ceil(Number(m[1])));
  }
  return null;
}

export async function handleQuickAddParse(request: Request): Promise<Response> {
  if (request.method !== "POST") return fail(405, "bad_request");
  if (!sameOriginOk(request)) return fail(403, "forbidden");
  const raw = await request.text();
  if (raw.length > 4000) return fail(400, "bad_request");
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return fail(400, "bad_request"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "bad_request");
  if (typeof body.text === "string" && body.text.length > MAX_TEXT) return fail(413, "too_long");
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const trip = typeof body.trip === "string" ? body.trip.trim() : "";
  const locale = body.locale === undefined ? "en" : body.locale;
  if (!text || !trip || !/^[A-Za-z0-9_-]{6,128}$/.test(trip)) return fail(400, "bad_request");
  if (!realDate(body.start) || !realDate(body.end) || body.end < body.start || !realDate(body.today)) return fail(400, "bad_request");
  if (!zoneOk(body.timeZone) || (locale !== "en" && locale !== "es" && locale !== "he")) return fail(400, "bad_request");

  const auth = await quickAddCaller(request, trip);
  if (!auth.ok) return fail(auth.status, auth.error);
  const proGemini = resolveProGemini(auth.caller.email);
  if (!proGemini && !aiEligible(body.eligibility, countryOf(request))) return fail(403, "not_eligible");
  const key = proGemini?.apiKey ?? geminiKey();
  if (!key) return fail(501, "not_enabled");

  const limit = await countAiRead(auth.caller.id);
  if (!limit.ok) return fail(429, limit.scope === "traveler" ? "rate_limited" : "quota_exceeded", { "retry-after": String(limit.retryAfter) });

  const ctx: ParseCtx = { start: body.start, end: body.end, today: body.today, timeZone: body.timeZone, lang: locale };
  const model = proGemini?.model ?? modelName();
  let response: Response;
  try {
    response = await withTimeout((signal) => fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: quickAddPrompt(text, ctx) }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 256, responseMimeType: "application/json", responseSchema: QUICK_ADD_SCHEMA },
      }),
      signal,
    }));
  } catch (e) {
    return isAbort(e) ? fail(504, "upstream_timeout") : fail(502, "upstream_failed");
  }
  let answer: unknown = null;
  try { answer = await response.json(); } catch { answer = null; }
  if (response.status === 429) {
    const retry = googleRetryAfter(response, answer);
    return fail(429, "quota_exceeded", retry ? { "retry-after": retry } : {});
  }
  if (!response.ok) return fail(502, "upstream_failed");
  const parts = (answer as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null)?.candidates?.[0]?.content?.parts ?? [];
  const content = parts.map((p) => (typeof p.text === "string" ? p.text : "")).join("");
  const parsed = jsonFromText(content);
  const checked = validateDraft(parsed, ctx);
  if (!checked.ok) return fail(422, "cannot_parse");
  const d = checked.draft;
  return reply({
    item: { title: d.title, type: d.kind, date: d.date ?? "", startTime: d.start ?? "", endTime: d.end ?? "", placeQuery: d.placeQuery, notes: d.notes },
    engine: "gemini",
    model,
  });
}

type CacheLike = { match(key: Request): Promise<Response | undefined>; put(key: Request, response: Response): Promise<void> };
function edgeCache(): CacheLike | null {
  return (globalThis as unknown as { caches?: { default?: CacheLike } }).caches?.default ?? null;
}

export type PlaceResult = { name: string; address: string; lat: number; lng: number };

/** Nominatim hits → the spec's results (at most 5). */
export function mapNominatim(hits: unknown): PlaceResult[] {
  if (!Array.isArray(hits)) return [];
  const out: PlaceResult[] = [];
  for (const hit of hits) {
    const h = (hit ?? {}) as { name?: unknown; display_name?: unknown; lat?: unknown; lon?: unknown };
    const address = typeof h.display_name === "string" ? h.display_name.trim().slice(0, 240) : "";
    const name = (typeof h.name === "string" && h.name.trim() ? h.name.trim() : address.split(",")[0]?.trim() ?? "").slice(0, 120);
    const lat = Number(h.lat), lng = Number(h.lon);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    out.push({ name, address, lat, lng });
    if (out.length >= 5) break;
  }
  return out;
}

const coord = (v: string | null, max: number) => {
  if (v === null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= max ? n : undefined;
};

export async function handlePlacesSearch(request: Request, waitUntil?: (p: Promise<unknown>) => void): Promise<Response> {
  if (request.method !== "GET") return fail(405, "bad_request");
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").replace(/\s+/g, " ").trim();
  const lang = url.searchParams.get("lang") ?? "en";
  const lat = coord(url.searchParams.get("lat"), 90);
  const lng = coord(url.searchParams.get("lng"), 180);
  if (q.length < 2 || q.length > 200 || (lang !== "en" && lang !== "es" && lang !== "he")) return fail(400, "bad_request");
  if (lat === undefined || lng === undefined || (lat === null) !== (lng === null)) return fail(400, "bad_request");

  const auth = await quickAddCaller(request, null);
  if (!auth.ok) return fail(auth.status === 403 ? 401 : auth.status, auth.status === 403 ? "unauthorized" : auth.error);

  const near = lat !== null && lng !== null ? { lat: lat as number, lng: lng as number } : null;
  const cacheKey = new Request("https://quick-add-places.cache/" + encodeURIComponent([q.toLowerCase(), lang, near ? near.lat.toFixed(2) + "," + near.lng.toFixed(2) : ""].join("|")));
  const cache = edgeCache();
  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => undefined);
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set("x-wgi-places-cache", "hit");
      return new Response(hit.body, { status: 200, headers });
    }
  }

  const proPlaces = await geocodePlacePro(q, auth.caller.email, { limit: 5 });
  if (proPlaces && proPlaces.length > 0) {
    const results: PlaceResult[] = proPlaces.map((p) => ({
      name: p.label.split(",")[0]?.trim() || p.label,
      address: p.label,
      lat: p.lat,
      lng: p.lng,
    }));
    const attribution = proPlaces[0].provider === "geoapify" ? "Powered by Geoapify" : "Search by LocationIQ";
    return reply({ results, attribution }, 200, { "x-wgi-places-cache": "pro" });
  }

  const slot = await takeNominatimSlot();
  if (!slot.ok) return fail(429, "rate_limited", { "retry-after": String(slot.retryAfter) });

  const upstream = new URL(DEFAULT_NOMINATIM);
  upstream.searchParams.set("format", "jsonv2");
  upstream.searchParams.set("limit", "5");
  upstream.searchParams.set("q", q);
  upstream.searchParams.set("accept-language", lang);
  if (near) {
    const f = (n: number) => n.toFixed(4);
    upstream.searchParams.set("viewbox", [f(near.lng - 0.5), f(near.lat + 0.5), f(near.lng + 0.5), f(near.lat - 0.5)].join(","));
    upstream.searchParams.set("bounded", "0");
  }
  let hits: unknown;
  try {
    const res = await withTimeout((signal) => fetch(upstream.toString(), {
      headers: {
        "user-agent": "WhiteGloveItineraries/2.1 (+https://whitegloveitineraries.com)",
        referer: "https://whitegloveitineraries.com/",
        accept: "application/json",
      },
      signal,
    }));
    if (res.status === 429) return fail(429, "rate_limited", { "retry-after": "1" });
    if (!res.ok) return fail(502, "upstream_failed");
    hits = await res.json();
  } catch (e) {
    return isAbort(e) ? fail(504, "upstream_timeout") : fail(502, "upstream_failed");
  }
  const results = mapNominatim(hits);
  const response = reply({ results, attribution: OSM_ATTRIBUTION }, 200, { "x-wgi-places-cache": "miss" });
  if (cache) {
    const stored = new Response(JSON.stringify({ results, attribution: OSM_ATTRIBUTION }), {
      headers: { "content-type": "application/json", "cache-control": "public, max-age=" + (results.length ? 7 : 1) * 86_400 },
    });
    const put = cache.put(cacheKey, stored).catch(() => undefined);
    if (waitUntil) waitUntil(put); else await put;
  }
  return response;
}

/** Answer a quick-add route (the Worker and the Next routes both call this). */
export async function serveQuickAdd(request: Request, waitUntil?: (p: Promise<unknown>) => void): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/api/quick-add/parse") return handleQuickAddParse(request);
  return handlePlacesSearch(request, waitUntil);
}
