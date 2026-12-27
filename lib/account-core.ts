import { mintAccountCookie } from "@/lib/account-session-revocation";
/**
 * The thin half of the account store: the Upstash reads and writes, the
 * session cookie, the password check and the few trip reads that sign-in,
 * the session check (/api/account/me), logout and the trip-identity and
 * native identity APIs need.
 *
 * Why it exists: lib/account-store.ts imports the whole product (the itinerary
 * model, AI helpers, push, flight status, time zones). On Workers Free a cold
 * request that only checks a cookie paid 40-60 ms of CPU just to load it.
 * This file imports nothing heavy: node crypto, the session HMAC, the password
 * derivation (which runs inside its Durable Object), the identity spelling and
 * the empty itinerary. Keep it that way; tests/account-core-imports.test.ts
 * fails if it grows a heavy import.
 *
 * lib/account-store.ts imports and re-exports every function here, so the old
 * and new import paths are the same functions, never copies.
 */
import { randomBytes, timingSafeEqual } from "crypto";
import { emptyItinerary } from "@/data/itinerary-empty";
import { deriveAccountPassword } from "@/lib/account-password";
import { accountCookieName, createAccountSession, parseAccountSession } from "@/lib/account-session";
import { identityKey } from "@/lib/identity";
import type { AccountData, AccountRecord, AccountSummary, SavedTrip } from "@/lib/account-store";

export { accountCookieName };

type RedisResult<T> = { result?: T };

export function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

export async function redis<T>(command: string | (string | number)[]) {
  const config = redisConfig();
  if (!config) return undefined;
  try {
    const restCommand = typeof command === "string";
    const response = await fetch(restCommand ? `${config.url}/${command}` : config.url, {
      ...(restCommand ? {} : { method: "POST", body: JSON.stringify(command) }),
      headers: { Authorization: `Bearer ${config.token}`, ...(restCommand ? {} : { "Content-Type": "application/json" }) },
      cache: "no-store",
    });
    if (!response.ok) return undefined;
    return (await response.json()) as RedisResult<T>;
  } catch {
    return undefined;
  }
}

/** Several commands in one Upstash round trip (POST /pipeline). Returns each result, or undefined on failure. */
export async function redisPipeline<T = unknown>(commands: (string | number)[][]): Promise<T[] | undefined> {
  const config = redisConfig();
  if (!config || !commands.length) return undefined;
  try {
    const response = await fetch(`${config.url}/pipeline`, {
      method: "POST",
      body: JSON.stringify(commands),
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return undefined;
    const rows = (await response.json()) as RedisResult<T>[];
    return Array.isArray(rows) ? rows.map((r) => r?.result as T) : undefined;
  } catch {
    return undefined;
  }
}

export function accountKey(email: string) {
  return `white-glove:account:${email}`;
}

export function dataKey(email: string) {
  return `white-glove:account-data:${email}`;
}

/**
 * The one spelling an account is stored under.
 *
 * An account is named by an email address or by a phone number, and both are
 * just strings — so both work as the key, provided each has exactly one
 * spelling. "(555) 123-4567" and "+1 555 123 4567" have to land on the same
 * account, or somebody signs up twice without meaning to.
 *
 * Anything unreadable falls back to trimmed lower case rather than being
 * rejected here, so an account made before this existed still looks itself up.
 */
export function normalizeId(identifier: string) {
  return identityKey(identifier);
}

export async function passwordMatches(password: string, record: AccountRecord) {
  if (!/^[a-f0-9]{128}$/.test(record.passwordHash)) return false;
  const actual = await deriveAccountPassword(password, record.salt);
  const left = Buffer.from(actual, "hex");
  const right = Buffer.from(record.passwordHash, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function hasAccountStorage() {
  return Boolean(redisConfig());
}

/** The original stateless cookie: the signed email only. Still read, and still valid until that account logs out. */
export function createSessionCookie(email: string) {
  return createAccountSession(email);
}

/**
 * The cookie a sign-in sets: a new-format cookie with a server-side session id
 * that logout revokes (lib/account-session-revocation.ts). Falls back to the
 * original format when the session store is missing or cannot be written.
 */
export async function createRevocableSessionCookie(email: string) {
  return mintAccountCookie(email);
}

export function readSessionEmail(cookieValue?: string) {
  return parseAccountSession(cookieValue);
}

export async function readJson<T>(key: string) {
  const response = await redis<string>(`get/${encodeURIComponent(key)}`);
  if (!response?.result) return undefined;
  try {
    return JSON.parse(response.result) as T;
  } catch {
    return undefined;
  }
}

export async function writeJson(key: string, value: unknown) {
  const response = await redis<string>(["SET", key, JSON.stringify(value)]);
  const ok = response?.result === "OK";
  // Keep the time-to-leave departure index in step with saved account data.
  if (ok && (key.startsWith("white-glove:account-data:") || key.startsWith("white-glove:account:"))) {
    const { bumpAccountCacheVersionForKey } = await import("./account-cache-version");
    await bumpAccountCacheVersionForKey(key);
  }
  if (ok && key.startsWith("white-glove:account-data:")) {
    const { afterJsonWrite } = await import("@/lib/time-to-leave-index");
    await afterJsonWrite(key, value);
  }
  return ok;
}

export async function getAccountRecord(email: string) {
  const normalized = normalizeId(email);
  return readJson<AccountRecord>(accountKey(normalized));
}

export async function verifyAccountStatus(email: string, password: string) {
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, reason: "missing" as const };
  if (!(await passwordMatches(password, record))) return { ok: false as const, reason: "credentials" as const };
  if (!record.verifiedAt) return { ok: false as const, reason: "unverified" as const, record };
  return { ok: true as const, record };
}

export async function getAccountData(email: string) {
  const normalized = normalizeId(email);
  const data = await readJson<AccountData>(dataKey(normalized));
  return data ?? { route: [], favorites: [] };
}

export function tripId() {
  return randomBytes(6).toString("base64url");
}

/**
 * The account's trips, migrating an older single-itinerary account on read.
 *
 * Nothing is written by this — an account that has never opened the switcher
 * keeps its record exactly as it was, and only starts carrying a `trips` array
 * the first time something is saved.
 */
export function withTrips(data: AccountData): { trips: SavedTrip[]; activeId: string } {
  const existing = data.trips?.filter((t) => t && t.id) ?? [];
  if (existing.length) {
    const activeId = existing.some((t) => t.id === data.activeTripId) ? data.activeTripId! : existing[0].id;
    return { trips: existing, activeId };
  }
  const now = data.updatedAt || new Date().toISOString();
  const itinerary = data.itinerary ?? emptyItinerary();
  const first: SavedTrip = {
    id: tripId(),
    name: itinerary.title?.trim() || "My trip",
    itinerary,
    route: data.route ?? [],
    // The old single share link belongs to this first trip.
    shareId: data.itineraryShareId,
    collaborators: data.itineraryCollaborators ?? [],
    createdAt: now,
    updatedAt: now,
  };
  return { trips: [first], activeId: first.id };
}

/**
 * Write the trips back, keeping the legacy fields in step with the open one.
 *
 * Everything outside this file still reads `data.itinerary` and `data.route`,
 * so the open trip is mirrored there on every write. Get that wrong and the
 * print view or a share link quietly shows a different trip than the builder.
 */
export function accountWithTrips(current: AccountData, trips: SavedTrip[], activeId: string): AccountData {
  const open = trips.find((t) => t.id === activeId) ?? trips[0];
  return {
    ...current,
    trips,
    activeTripId: open?.id,
    route: open?.route ?? [],
    itinerary: open?.itinerary,
    itineraryShareId: open?.shareId,
    itineraryCollaborators: open?.collaborators ?? [],
    updatedAt: new Date().toISOString(),
  };
}

export function travelerShareKey(shareId: string) {
  return `white-glove:traveler-share:${shareId}`;
}

/**
 * What any trip token points at — a trip-wide share (client or "self") or one
 * traveler's own door. Used by the traveler-identity layer to tie a personal
 * code or a bearer token to the trip a request names. Never returns the
 * whole-trip token for a traveler door.
 */
export async function resolveTripShare(shareId: string): Promise<{ ownerEmail: string; tripId: string; travelerId?: string } | null> {
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(shareId)) return null;
  const owner = await getShareOwnerEmail(shareId);
  if (owner) {
    const trip = withTrips(await getAccountData(owner)).trips.find((t) => t.shareId === shareId);
    return trip ? { ownerEmail: normalizeId(owner), tripId: trip.id } : null;
  }
  const rec = await readJson<{ ownerEmail: string; tripId: string; travelerId: string }>(travelerShareKey(shareId));
  if (!rec) return null;
  const trip = withTrips(await getAccountData(rec.ownerEmail)).trips.find((t) => t.id === rec.tripId);
  if (!trip || trip.travelerShares?.[rec.travelerId] !== shareId) return null;
  return { ownerEmail: normalizeId(rec.ownerEmail), tripId: rec.tripId, travelerId: rec.travelerId };
}

/** One trip of one owner, read for the identity layer (roster, names). */
export async function getTripForIdentity(ownerEmail: string, tripId: string): Promise<SavedTrip | null> {
  return withTrips(await getAccountData(ownerEmail)).trips.find((t) => t.id === tripId) ?? null;
}

/**
 * The traveler's own door for a personal-code holder: their existing
 * traveler token when they have one (private invite or legacy link), or a new
 * personal-code record. Written in one compare-and-set with the trip.
 */
export async function ensurePersonalTravelerShare(ownerEmail: string, tripId: string, travelerId: string): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const owner = normalizeId(ownerEmail);
  const key = dataKey(owner);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = (await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if (!raw) return null;
    const data = JSON.parse(raw) as AccountData;
    const { trips, activeId } = withTrips(data);
    const trip = trips.find((t) => t.id === tripId);
    if (!trip?.itinerary.travelers?.some((p) => p.id === travelerId)) return null;
    const existing = trip.travelerShares?.[travelerId];
    if (existing && await readJson(travelerShareKey(existing))) return existing;
    const token = shareToken();
    const now = new Date().toISOString();
    const updated: SavedTrip = {
      ...trip,
      travelerShares: { ...trip.travelerShares, [travelerId]: token },
      itinerary: { ...trip.itinerary, travelers: (trip.itinerary.travelers ?? []).map((p) => p.id === travelerId ? { ...p, hasOwnAccess: true } : p) },
      updatedAt: now,
    };
    const next = accountWithTrips(data, trips.map((t) => t.id === tripId ? updated : t), activeId);
    const result = await redis<number>([
      "EVAL", "if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); redis.call('SET',KEYS[2],ARGV[3]); return 1",
      2, key, travelerShareKey(token), raw, JSON.stringify(next), JSON.stringify({ ownerEmail: owner, tripId, travelerId, personal: true, createdAt: now }),
    ]);
    if (!result) return null;
    if (result.result === 1) {
      const { bumpAccountCacheVersion } = await import("./account-cache-version");
      await bumpAccountCacheVersion(owner);
      return token;
    }
  }
  return null;
}

/** Rename one traveler on the trip itself — the one place a name lives. */
export async function renameTripTraveler(ownerEmail: string, tripId: string, travelerId: string, name: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!clean) return false;
  const owner = normalizeId(ownerEmail);
  const key = dataKey(owner);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = (await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if (!raw) return false;
    const data = JSON.parse(raw) as AccountData;
    const { trips, activeId } = withTrips(data);
    const trip = trips.find((t) => t.id === tripId);
    if (!trip?.itinerary.travelers?.some((p) => p.id === travelerId)) return false;
    const updated: SavedTrip = { ...trip, itinerary: { ...trip.itinerary, travelers: trip.itinerary.travelers.map((p) => p.id === travelerId ? { ...p, name: clean } : p) }, updatedAt: new Date().toISOString() };
    const next = accountWithTrips(data, trips.map((t) => t.id === tripId ? updated : t), activeId);
    const result = await redis<number>(["EVAL", "if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); return 1", 1, key, raw, JSON.stringify(next)]);
    if (!result) return false;
    if (result.result === 1) {
      const { bumpAccountCacheVersion } = await import("./account-cache-version");
      await bumpAccountCacheVersion(owner);
      return true;
    }
  }
  return false;
}

export function shareKey(shareId: string) {
  return `white-glove:itinerary-share:${shareId}`;
}

export function shareToken() {
  return randomBytes(9).toString("base64url"); // ~12 url-safe chars
}

export async function getShareOwnerEmail(shareId: string): Promise<string | null> {
  const rec = await readJson<{ ownerEmail: string }>(shareKey(shareId));
  return rec?.ownerEmail ?? null;
}

/** The header's summary of an account, from a record and data already read. */
export function summarizeAccount(email: string, record: AccountRecord, data: { route: unknown[]; favorites: unknown[] }): AccountSummary {
  return {
    email,
    name: record.name,
    phone: record.phone,
    routeCount: data.route.length,
    favoriteCount: data.favorites.length,
    createdAt: record.createdAt,
    verifiedAt: record.verifiedAt,
    avatarMediaId: record.avatarMediaId,
  };
}

export async function getCurrentAccountSummary(cookieValue?: string): Promise<AccountSummary | null> {
  const email = readSessionEmail(cookieValue);
  if (!email) return null;
  const [record, data] = await Promise.all([getAccountRecord(email), getAccountData(email)]);
  if (!record) return null;
  return summarizeAccount(email, record, data);
}

export async function deleteKey(key: string) {
  const response = await redis(`del/${encodeURIComponent(key)}`);
  if (key.startsWith("white-glove:account-data:") || key.startsWith("white-glove:account:")) {
    const { bumpAccountCacheVersionForKey } = await import("./account-cache-version");
    await bumpAccountCacheVersionForKey(key);
  }
  if (key.startsWith("white-glove:account-data:")) {
    const { afterKeyDelete } = await import("@/lib/time-to-leave-index");
    await afterKeyDelete(key);
  }
  return Boolean(response);
}

export async function getCurrentAccountData(cookieValue?: string) {
  const email = readSessionEmail(cookieValue);
  if (!email) return null;
  const [record, data] = await Promise.all([getAccountRecord(email), getAccountData(email)]);
  if (!record) return null;
  return { email, record, data };
}

/**
 * Is this account's record gone from the store? True only when the store
 * answered and has no record (the account was deleted). False when the record
 * is there, and also when the store is not configured or cannot be reached, so
 * an outage never turns a signed-in visitor into a signed-out one.
 */
export async function accountRecordGone(email: string): Promise<boolean> {
  const config = redisConfig();
  if (!config) return false;
  try {
    const response = await fetch(config.url, {
      method: "POST",
      body: JSON.stringify(["EXISTS", accountKey(normalizeId(email))]),
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return false;
    const body = (await response.json()) as { result?: unknown; error?: string };
    if (body.error) return false;
    return body.result === 0;
  } catch {
    return false;
  }
}
