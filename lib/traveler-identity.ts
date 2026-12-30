/**
 * TRAVELER IDENTITY — one person, one participant, on every device.
 *
 * Owner decision (Avraham via Maneger, 7 Dec 2026, 3:14 PM ET): a traveler
 * gets into a trip with EITHER their personal code (per traveler, per trip)
 * OR their email sign-in, and both give full access — itinerary, chat,
 * wallet, payments and the traveler form. Behind WGI_TRAVELER_CODES=1.
 *
 * The identity is the PARTICIPANT on the server (white-glove:ti:members:<group>),
 * one per itinerary traveler plus the organizer. A device never creates one:
 * a code or a password proves which existing participant you are, and a
 * device then remembers that proof as a revocable "token family"
 * (white-glove:ti:fam:<id>):
 *   - native app: short access token (HMAC-signed, 15 min) + rotating refresh
 *     token (random, stored only as a keyed hash; reuse revokes that family);
 *   - web: a 400-day HttpOnly cookie per traveler door, signed, same family check.
 * Every redeem/login is its own family, so one phone can hold several trips
 * and travelers with no device-wide session. Rotating a code (cv+1), removing
 * a traveler or merging them away ends every family that depended on it.
 *
 * Participant IDs for people who already chat are kept exactly: the
 * organizer and an emailed invitee keep sha256(JSON[group, email]) — the
 * family chat's existing member ID (lib/trip-group-identity.ts) — so no
 * message has to be rewritten. Travelers with no email get a random ID.
 *
 * Cost (Workers Free, 10 ms CPU): HMAC/SHA-256 on WebCrypto only; verifying a
 * request is one signature check plus ONE Upstash pipeline call
 * (HGETALL family + HGET member). The account blob is read only when a code
 * is redeemed, a password signs in, or the organizer manages the roster.
 */
// The thin account core, not lib/account-store: these routes must not load
// the whole product on a cold request (see lib/account-core.ts).
import {
  ensurePersonalTravelerShare, getAccountData, getAccountRecord, getTripForIdentity,
  normalizeId, readJson, renameTripTraveler, resolveTripShare, travelerShareKey, verifyAccountStatus, withTrips,
} from "@/lib/account-core";
import type { SavedTrip, TravelerGrant } from "@/lib/account-store";
import { identityKey } from "@/lib/identity";
import { isProEmail } from "@/lib/pro";
import {
  b64url, formatPersonalCode, generatePersonalCode, hmacHex, normalizePersonalCode, openText, randomBytes, randomHex,
  safeEqual, sealText, sha256Hex, signToken, verifyToken,
} from "@/lib/identity-crypto";
import type {
  NativeIdentityErrorCode, NativeParticipant, NativeTokenResponse, NativeTraveler, NativeTravelerResult, ParticipantRole,
} from "@/types/native-identity";

export function travelerCodesEnabled(): boolean {
  return process.env.WGI_TRAVELER_CODES === "1";
}

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 180 * 24 * 3600;
export const WEB_COOKIE_SECONDS = 400 * 24 * 3600;
const REFRESH_RACE_GRACE_MS = 20_000;
const CODE_TOMBSTONE_SECONDS = 30 * 24 * 3600;
export const SITE_ORIGIN = "https://whitegloveitineraries.com";

/* ---- Upstash ------------------------------------------------------------- */

export class IdentityStoreError extends Error {}
function config() {
  const url = process.env.UPSTASH_REDIS_REST_URL; const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new IdentityStoreError("Identity storage is not configured.");
  return { url: url.replace(/\/$/, ""), token };
}
export async function rcmd<T>(args: (string | number)[]): Promise<T> {
  const { url, token } = config();
  const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(args), cache: "no-store" });
  if (!response.ok) throw new IdentityStoreError("Identity storage is unavailable.");
  const data = await response.json() as { result: T; error?: string };
  if (data.error) throw new IdentityStoreError("Identity storage refused a command.");
  return data.result;
}
export async function rpipe(commands: (string | number)[][]): Promise<unknown[]> {
  const { url, token } = config();
  const response = await fetch(`${url}/pipeline`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(commands), cache: "no-store" });
  if (!response.ok) throw new IdentityStoreError("Identity storage is unavailable.");
  const rows = await response.json() as { result?: unknown; error?: string }[];
  return rows.map((row) => { if (row.error) throw new IdentityStoreError("Identity storage refused a command."); return row.result; });
}

export const IK = {
  trip: (g: string) => `white-glove:ti:trip:${g}`,
  members: (g: string) => `white-glove:ti:members:${g}`,
  byTraveler: (g: string) => `white-glove:ti:by-traveler:${g}`,
  code: (h: string) => `white-glove:ti:code:${h}`,
  codeOld: (h: string) => `white-glove:ti:code-old:${h}`,
  fam: (f: string) => `white-glove:ti:fam:${f}`,
  famsOf: (g: string, m: string) => `white-glove:ti:fams:${g}:${m}`,
  refresh: (h: string) => `white-glove:ti:rt:${h}`,
  merges: (g: string) => `white-glove:ti:merges:${g}`,
};

/* ---- participants -------------------------------------------------------- */

export type TripMember = {
  id: string;
  travelerId: string | null;
  role: ParticipantRole;
  name: string;
  /** Code version: bumps on every issue/rotate/remove; code-based sign-ins carry it. */
  cv: number;
  status: "active" | "revoked" | "merged";
  mergedInto?: string;
  codeHash?: string;
  codeSealed?: string;
  codeIssuedAt?: string;
  createdAt: string;
  updatedAt: string;
};
export type Roster = { group: string; ownerEmail: string; tripId: string; trip: SavedTrip; members: Map<string, TripMember>; byTraveler: Map<string, string> };

export async function tripGroup(ownerEmail: string, tripId: string): Promise<string> {
  // Identical to the family chat's group key (lib/trip-group-identity.ts).
  return sha256Hex(JSON.stringify([identityKey(ownerEmail), tripId]));
}
export async function emailMemberId(group: string, email: string): Promise<string> {
  return sha256Hex(JSON.stringify([group, identityKey(email)]));
}
function parseMembers(flat: unknown): Map<string, TripMember> {
  const out = new Map<string, TripMember>();
  const list = Array.isArray(flat) ? flat as string[] : [];
  for (let i = 0; i + 1 < list.length; i += 2) { try { out.set(list[i], JSON.parse(list[i + 1]) as TripMember); } catch { /* skip a damaged row */ } }
  return out;
}
function parseHash(flat: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const list = Array.isArray(flat) ? flat as string[] : [];
  for (let i = 0; i + 1 < list.length; i += 2) out[list[i]] = list[i + 1];
  return out;
}
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Traveler";

/**
 * The trip's participants, created lazily from the itinerary — the organizer
 * and one per traveler. Idempotent and race-safe (HSETNX). Names follow the
 * traveler record, which is the one place a name lives.
 */
export async function ensureRoster(ownerEmail: string, tripId: string): Promise<Roster | null> {
  const owner = identityKey(ownerEmail);
  const trip = await getTripForIdentity(owner, tripId);
  if (!trip) return null;
  const group = await tripGroup(owner, tripId);
  const [membersRaw, byTravelerRaw] = await rpipe([["HGETALL", IK.members(group)], ["HGETALL", IK.byTraveler(group)]]);
  const members = parseMembers(membersRaw);
  const byTraveler = new Map(Object.entries(parseHash(byTravelerRaw)));
  const now = new Date().toISOString();
  const writes: (string | number)[][] = [["SET", IK.trip(group), JSON.stringify({ ownerEmail: owner, tripId }), "NX"]];
  const organizerId = await emailMemberId(group, owner);
  if (!members.has(organizerId)) {
    const record = await getAccountRecord(owner);
    const organizer: TripMember = { id: organizerId, travelerId: null, role: "organizer", name: record?.name?.trim() || "Trip organizer", cv: 0, status: "active", createdAt: now, updatedAt: now };
    members.set(organizerId, organizer);
    writes.push(["HSETNX", IK.members(group), organizerId, JSON.stringify(organizer)]);
  }
  const used = new Set([...byTraveler.values(), organizerId]);
  const created: string[] = [];
  for (const traveler of trip.itinerary.travelers ?? []) {
    const role: ParticipantRole = traveler.participantRole === "co-organizer" ? "co-organizer" : "traveler";
    const name = traveler.name?.trim().slice(0, 60) || "Traveler";
    const existingId = byTraveler.get(traveler.id);
    if (existingId) {
      const member = members.get(existingId);
      if (member && (member.name !== name || member.role !== role)) {
        const next = { ...member, name, role, updatedAt: now };
        members.set(existingId, next);
        writes.push(["HSET", IK.members(group), existingId, JSON.stringify(next)]);
      }
      continue;
    }
    let id = traveler.email?.trim() ? await emailMemberId(group, traveler.email) : randomHex(32);
    if (used.has(id)) id = randomHex(32);
    used.add(id);
    const member: TripMember = { id, travelerId: traveler.id, role, name, cv: 0, status: "active", createdAt: now, updatedAt: now };
    byTraveler.set(traveler.id, id);
    members.set(id, member);
    created.push(traveler.id);
    writes.push(["HSETNX", IK.byTraveler(group), traveler.id, id], ["HSETNX", IK.members(group), id, JSON.stringify(member)]);
  }
  if (writes.length) await rpipe(writes);
  if (created.length) {
    // Two first visits at once: whoever's HSETNX landed first wins; re-read.
    const [winners, again] = await rpipe([["HGETALL", IK.byTraveler(group)], ["HGETALL", IK.members(group)]]);
    return { group, ownerEmail: owner, tripId, trip, members: parseMembers(again), byTraveler: new Map(Object.entries(parseHash(winners))) };
  }
  return { group, ownerEmail: owner, tripId, trip, members, byTraveler };
}

/** id → {name, role} for rendering chat by participant, not by a copied name. */
export async function readRosterNames(group: string): Promise<Record<string, { name: string; role: ParticipantRole }>> {
  const members = parseMembers(await rcmd(["HGETALL", IK.members(group)]));
  const out: Record<string, { name: string; role: ParticipantRole }> = {};
  for (const [id, member] of members) {
    const shown = member.status === "merged" && member.mergedInto ? members.get(member.mergedInto) ?? member : member;
    out[id] = { name: shown.name, role: shown.role };
  }
  return out;
}

async function readMember(group: string, memberId: string): Promise<TripMember | null> {
  const raw = await rcmd<string | null>(["HGET", IK.members(group), memberId]);
  try { return raw ? JSON.parse(raw) as TripMember : null; } catch { return null; }
}
async function writeMember(group: string, member: TripMember) {
  await rcmd(["HSET", IK.members(group), member.id, JSON.stringify(member)]);
}

/** The participant an email account is on this trip, if any (organizer or a traveler with that email). */
export async function memberForAccount(roster: Roster, accountEmail: string, preferTravelerId?: string): Promise<TripMember | null> {
  const email = identityKey(accountEmail);
  if (email === roster.ownerEmail) return roster.members.get(await emailMemberId(roster.group, email)) ?? null;
  const travelers = (roster.trip.itinerary.travelers ?? []).filter((t) => t.email && identityKey(t.email) === email);
  const pick = travelers.find((t) => t.id === preferTravelerId) ?? travelers[0];
  const id = pick ? roster.byTraveler.get(pick.id) : undefined;
  const member = id ? roster.members.get(id) : undefined;
  return member && member.status === "active" ? member : null;
}

/* ---- personal codes ------------------------------------------------------- */

const ISSUE_CODE = `
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
if ARGV[3] ~= '' then redis.call('SET', KEYS[2], ARGV[3]) end
if ARGV[5] == '1' then
  redis.call('DEL', KEYS[3])
  redis.call('SET', KEYS[4], ARGV[4], 'EX', ${CODE_TOMBSTONE_SECONDS})
end
return 1`;

export type IssuedCode = { code: string; link: string; member: TripMember; travelerShareId: string | null };

/** Issue (or rotate) a traveler's personal code. Rotation ends every code-based sign-in for them. */
export async function issuePersonalCode(ownerEmail: string, tripId: string, travelerId: string): Promise<IssuedCode | null> {
  const roster = await ensureRoster(ownerEmail, tripId);
  const memberId = roster?.byTraveler.get(travelerId);
  const member = memberId ? roster!.members.get(memberId) : undefined;
  if (!roster || !member || member.status === "merged") return null;
  const code = generatePersonalCode();
  const hash = await hmacHex("code", code);
  const now = new Date().toISOString();
  const next: TripMember = { ...member, cv: member.cv + 1, status: "active", codeHash: hash, codeSealed: await sealText(code, `${roster.group}:${member.id}`), codeIssuedAt: now, updatedAt: now };
  const old = member.codeHash;
  await rcmd(["EVAL", ISSUE_CODE, 4, IK.members(roster.group), IK.code(hash), IK.code(old ?? "none"), IK.codeOld(old ?? "none"),
    member.id, JSON.stringify(next), JSON.stringify({ g: roster.group, m: member.id }), JSON.stringify({ g: roster.group, m: member.id, at: now }), old ? "1" : "0"]);
  const travelerShareId = await ensurePersonalTravelerShare(roster.ownerEmail, tripId, travelerId);
  return { code: formatPersonalCode(code), link: `${SITE_ORIGIN}/join#c=${code}`, member: next, travelerShareId };
}

/** Remove a traveler's access: their code stops working and every sign-in of theirs ends. */
export async function revokeTravelerAccess(ownerEmail: string, tripId: string, travelerId: string): Promise<boolean> {
  const roster = await ensureRoster(ownerEmail, tripId);
  const memberId = roster?.byTraveler.get(travelerId);
  const member = memberId ? roster!.members.get(memberId) : undefined;
  if (!roster || !member) return false;
  const now = new Date().toISOString();
  const next: TripMember = { ...member, cv: member.cv + 1, status: "revoked", codeHash: undefined, codeSealed: undefined, updatedAt: now };
  await rcmd(["EVAL", ISSUE_CODE, 4, IK.members(roster.group), IK.code("none"), IK.code(member.codeHash ?? "none"), IK.codeOld(member.codeHash ?? "none"),
    member.id, JSON.stringify(next), "", JSON.stringify({ g: roster.group, m: member.id, at: now }), member.codeHash ? "1" : "0"]);
  await revokeFamiliesOf(roster.group, member.id, "access-removed");
  return true;
}

export async function readIssuedCode(group: string, member: TripMember): Promise<string | null> {
  if (!member.codeSealed) return null;
  const code = await openText(member.codeSealed, `${group}:${member.id}`);
  return code ? formatPersonalCode(code) : null;
}

/* ---- token families --------------------------------------------------------- */

type FamilyFields = {
  group: string; member: string; owner: string; trip: string; traveler: string; tshare: string; share: string;
  via: "code" | "email"; client: "native" | "web"; cv: string; email: string; current?: string; prev?: string;
  rotatedAt?: string; revoked?: string; createdAt: string;
};

export type Outcome<T> = { ok: true; value: T } | { ok: false; status: 400 | 401 | 403 | 404 | 409 | 410 | 429 | 503; error: NativeIdentityErrorCode; message: string; trips?: { shareId: string; title: string }[] };
const fail = <T>(status: 400 | 401 | 403 | 404 | 409 | 410 | 429 | 503, error: NativeIdentityErrorCode, message: string): Outcome<T> => ({ ok: false, status, error, message });

type FamilyInput = { group: string; member: TripMember; ownerEmail: string; tripId: string; travelerShareId: string | null; share: string; via: "code" | "email"; client: "native" | "web"; accountEmail?: string };

async function createFamily(input: FamilyInput): Promise<{ familyId: string; refreshToken?: string }> {
  const familyId = randomHex(16);
  const fields: FamilyFields = {
    group: input.group, member: input.member.id, owner: input.ownerEmail, trip: input.tripId, traveler: input.member.travelerId ?? "",
    tshare: input.travelerShareId ?? "", share: input.share, via: input.via, client: input.client, cv: String(input.member.cv),
    email: input.accountEmail ?? "", createdAt: new Date().toISOString(),
  };
  const ttl = input.client === "web" ? WEB_COOKIE_SECONDS : REFRESH_TTL_SECONDS;
  const commands: (string | number)[][] = [];
  let refreshToken: string | undefined;
  if (input.client === "native") {
    refreshToken = `wgir1.${b64url(randomBytes(32))}`;
    const hash = await hmacHex("refresh", refreshToken);
    fields.current = hash;
    commands.push(["SET", IK.refresh(hash), familyId, "EX", ttl]);
  }
  commands.unshift(["HSET", IK.fam(familyId), ...Object.entries(fields).flat()], ["EXPIRE", IK.fam(familyId), ttl]);
  commands.push(["SADD", IK.famsOf(input.group, input.member.id), familyId], ["EXPIRE", IK.famsOf(input.group, input.member.id), WEB_COOKIE_SECONDS]);
  await rpipe(commands);
  return { familyId, refreshToken };
}

async function accessTokenFor(familyId: string, group: string, memberId: string, pro = false): Promise<string> {
  return signToken("wgia1", {
    f: familyId,
    g: group,
    m: memberId,
    e: Math.floor(Date.now() / 1000) + ACCESS_TTL_SECONDS,
    ...(pro ? { pro: true } : {}),
  });
}

function participantFrom(member: TripMember, trip: SavedTrip | null, share: string, travelerShareId: string | null): NativeParticipant {
  const it = trip?.itinerary;
  return {
    id: member.id, name: member.name, role: member.role, travelerId: member.travelerId,
    trip: { shareId: share, travelerShareId, title: it?.title || trip?.name || "Your trip", startDate: it?.startDate ?? "", endDate: it?.endDate ?? "" },
  };
}

async function tokenResponse(input: FamilyInput, trip: SavedTrip): Promise<NativeTokenResponse> {
  const family = await createFamily(input);
  const pro = input.via === "email" && isProEmail(input.accountEmail);
  return {
    tokenType: "Bearer",
    accessToken: await accessTokenFor(family.familyId, input.group, input.member.id, pro),
    expiresIn: ACCESS_TTL_SECONDS,
    refreshToken: family.refreshToken!,
    refreshExpiresIn: REFRESH_TTL_SECONDS,
    via: input.via,
    participant: participantFrom(input.member, trip, input.share, input.travelerShareId),
    ...(pro ? { pro: true } : {}),
  };
}

/* ---- redeem a personal code ---------------------------------------------------- */

type Proven = { roster: Roster; member: TripMember; travelerShareId: string | null; share: string };

/**
 * Prove a personal code. `shareId` (any token of the trip) must match the
 * code's trip when given; `memberId` (the "Who are you?" pick) must match
 * the code's traveler when given. Every miss gets the same 404.
 */
export async function proveCode(rawCode: unknown, shareId?: string | null, memberId?: string | null): Promise<Outcome<Proven>> {
  const code = normalizePersonalCode(rawCode);
  if (!code) return fail(400, "bad-request", "Enter the 10-character personal code.");
  const hash = await hmacHex("code", code);
  const [live, old] = await rpipe([["GET", IK.code(hash)], ["GET", IK.codeOld(hash)]]) as (string | null)[];
  const miss = fail<Proven>(404, "code-not-recognized", "That code doesn't match this trip. Check it, or ask the organizer.");
  if (!live) return old ? fail(410, "code-replaced", "That code was replaced. Ask the organizer for your current code.") : miss;
  const { g, m } = JSON.parse(live) as { g: string; m: string };
  if (memberId && memberId !== m) return miss;
  const meta = await rcmd<string | null>(["GET", IK.trip(g)]);
  if (!meta) return miss;
  const { ownerEmail, tripId } = JSON.parse(meta) as { ownerEmail: string; tripId: string };
  if (shareId) {
    const share = await resolveTripShare(shareId);
    if (!share || share.ownerEmail !== ownerEmail || share.tripId !== tripId) return miss;
  }
  const roster = await ensureRoster(ownerEmail, tripId);
  const member = roster?.members.get(m);
  if (!roster || !member || member.status !== "active" || !member.travelerId) return fail(410, "revoked", "This traveler's access was removed. Ask the organizer.");
  if (!member.codeHash || !safeEqual(member.codeHash, hash)) return fail(410, "code-replaced", "That code was replaced. Ask the organizer for your current code.");
  const travelerShareId = await ensurePersonalTravelerShare(ownerEmail, tripId, member.travelerId);
  return { ok: true, value: { roster, member, travelerShareId, share: shareId || travelerShareId || "" } };
}

/** Native redeem: idempotent per traveler (same participant every time), a new token family each call. */
export async function redeemForNative(shareId: string | null | undefined, personalCode: string): Promise<Outcome<NativeTokenResponse>> {
  const proven = await proveCode(personalCode, shareId);
  if (!proven.ok) return proven;
  const { roster, member, travelerShareId, share } = proven.value;
  return { ok: true, value: await tokenResponse({ group: roster.group, member, ownerEmail: roster.ownerEmail, tripId: roster.tripId, travelerShareId, share, via: "code", client: "native" }, roster.trip) };
}

/** Web claim: the same proof, remembered by a 400-day cookie on this traveler's door. */
export async function claimForWeb(code: unknown, shareId?: string | null, memberId?: string | null): Promise<Outcome<{ cookieName: string; cookieValue: string; openPath: string; participant: NativeParticipant }>> {
  const proven = await proveCode(code, shareId, memberId);
  if (!proven.ok) return proven;
  const { roster, member, travelerShareId, share } = proven.value;
  if (!travelerShareId) return fail(503, "unavailable", "Your trip could not be opened. Please try again.");
  const family = await createFamily({ group: roster.group, member, ownerEmail: roster.ownerEmail, tripId: roster.tripId, travelerShareId, share, via: "code", client: "web" });
  return { ok: true, value: {
    cookieName: await webCookieName(travelerShareId),
    cookieValue: await signToken("wgiw1", { f: family.familyId, g: roster.group, m: member.id }),
    openPath: `/t/${encodeURIComponent(travelerShareId)}/app`,
    participant: participantFrom(member, roster.trip, share, travelerShareId),
  } };
}

/* ---- email + password sign-in ------------------------------------------------- */

/**
 * The website's own password check (verifyAccountStatus — PBKDF2 offloaded to
 * the ACCOUNT_PASSWORD_DERIVATION Durable Object on Workers), not a fork.
 * Wrong email, wrong password, unverified or Google-only account: one answer.
 */
export async function loginForNative(email: string, password: string, shareId?: string | null, secondFactorCode?: unknown): Promise<Outcome<NativeTokenResponse>> {
  const status = await verifyAccountStatus(email, password).catch(() => null);
  if (!status?.ok) return fail(401, "invalid-credentials", "Those details do not match our records.");
  return loginForNativeAccount(email, shareId, secondFactorCode);
}

/** Same token response as password login, after the caller has already proved who the account is. */
export async function loginForNativeAccount(email: string, shareId?: string | null, secondFactorCode?: unknown): Promise<Outcome<NativeTokenResponse>> {
  // Two-step sign-in: checked after the account is known and before any token is made.
  {
    const { twoFactorCodeMatches, twoFactorEnabled } = await import("@/lib/two-factor");
    const account = identityKey(email);
    if (await twoFactorEnabled(account)) {
      if (typeof secondFactorCode !== "string" || !secondFactorCode.trim()) return fail(401, "two-factor-required", "Enter the 6-digit code from your authenticator app.");
      if (!(await twoFactorCodeMatches(account, secondFactorCode))) return fail(401, "two-factor-invalid", "That code did not match.");
    }
  }
  const account = identityKey(email);
  let target: { ownerEmail: string; tripId: string; travelerId?: string; share: string } | null = null;
  let listed: { shareId: string; title: string }[] | undefined;
  if (shareId) {
    const share = await resolveTripShare(shareId);
    if (share) target = { ...share, share: shareId };
  } else {
    const options = await tripsForAccount(account);
    if (options.length > 0) {
      listed = options.map(({ share, title }) => ({ shareId: share, title }));
      target = options.length > 1 ? pickDefaultTrip(options) : options[0];
    } else {
      target = null;
    }
  }
  if (!target) return fail(403, "not-on-trip", "This account isn't on that trip. Use your personal code, or ask the organizer.");
  const roster = await ensureRoster(target.ownerEmail, target.tripId);
  const member = roster ? await memberForAccount(roster, account, target.travelerId) : null;
  if (!roster || !member) return fail(403, "not-on-trip", "This account isn't on that trip. Use your personal code, or ask the organizer.");
  const travelerShareId = member.travelerId ? await ensurePersonalTravelerShare(roster.ownerEmail, roster.tripId, member.travelerId) : null;
  const value = await tokenResponse({ group: roster.group, member, ownerEmail: roster.ownerEmail, tripId: roster.tripId, travelerShareId, share: target.share, via: "email", client: "native", accountEmail: account }, roster.trip);
  return { ok: true, value: listed ? { ...value, trips: listed } : value };
}


/** Same inbox filter as listTravelerInvites, without loading lib/account-store. */
async function listTravelerInvitesThin(email: string): Promise<{ invites: { shareId: string; title: string }[] }> {
  const viewer = normalizeId(email);
  const tokens = await readJson<string[]>(`white-glove:traveler-invites:${viewer}`) ?? [];
  const invites = await Promise.all(tokens.slice(0, 10).map(async (shareId) => {
    const rec = await readJson<{ ownerEmail: string; tripId: string; travelerId: string; invitedEmail?: string; personal?: boolean }>(travelerShareKey(shareId));
    if (!rec) return null;
    if (!viewer || (rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== rec.invitedEmail)) return null;
    const data = await getAccountData(rec.ownerEmail);
    const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
    const traveler = trip?.itinerary.travelers?.find((p) => p.id === rec.travelerId);
    if (!trip || !traveler || trip.travelerShares?.[traveler.id] !== shareId) return null;
    if (rec.invitedEmail && normalizeId(traveler.email ?? "") !== rec.invitedEmail) return null;
    if (!rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== normalizeId(traveler.email ?? "")) return null;
    const personal = Boolean(rec.invitedEmail || rec.personal);
    return personal ? { shareId, title: trip.itinerary.title } : null;
  }));
  return { invites: invites.filter((invite) => invite !== null) };
}

type AccountTripOption = { ownerEmail: string; tripId: string; travelerId?: string; share: string; title: string; updatedAt?: string; active?: boolean };

function pickDefaultTrip(options: AccountTripOption[]): AccountTripOption | null {
  const active = options.find((option) => option.active);
  if (active) return active;
  return [...options].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))[0] ?? null;
}

async function tripsForAccount(account: string): Promise<AccountTripOption[]> {
  const data = await getAccountData(account);
  const owned = data.trips ?? [];
  const out: AccountTripOption[] = owned.filter((t) => t.shareId).map((t) => ({ ownerEmail: account, tripId: t.id, share: t.shareId!, title: t.itinerary?.title || t.name, updatedAt: t.updatedAt, active: t.id === data.activeTripId }));
  // Loaded only here, after a password has matched: private invites need the
  // full store's share redaction, which the thin core leaves out.
  const invites = await listTravelerInvitesThin(account).catch(() => ({ invites: [] as { shareId: string; title: string }[] }));
  for (const invite of invites.invites) {
    const share = await resolveTripShare(invite.shareId);
    if (share) out.push({ ...share, share: invite.shareId, title: invite.title });
  }
  return out.slice(0, 20);
}

/* ---- refresh, verify, revoke ------------------------------------------------- */

const ROTATE = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 'gone' end
if redis.call('HGET', KEYS[1], 'revoked') then return 'revoked' end
local current = redis.call('HGET', KEYS[1], 'current')
if current == ARGV[1] then
  redis.call('HSET', KEYS[1], 'current', ARGV[2], 'prev', ARGV[1], 'rotatedAt', ARGV[3])
  redis.call('EXPIRE', KEYS[1], ARGV[4])
  redis.call('SET', KEYS[2], ARGV[5], 'EX', ARGV[4])
  return 'ok'
end
local prev = redis.call('HGET', KEYS[1], 'prev')
local at = tonumber(redis.call('HGET', KEYS[1], 'rotatedAt') or '0')
if prev == ARGV[1] and (tonumber(ARGV[3]) - at) < tonumber(ARGV[6]) then return 'race' end
redis.call('HSET', KEYS[1], 'revoked', 'reuse:' .. ARGV[3])
return 'reuse'`;

export async function refreshForNative(refreshToken: unknown): Promise<Outcome<NativeTokenResponse>> {
  if (typeof refreshToken !== "string" || !/^wgir1\.[A-Za-z0-9_-]{43}$/.test(refreshToken)) return fail(401, "unauthorized", "Sign in again.");
  const hash = await hmacHex("refresh", refreshToken);
  const familyId = await rcmd<string | null>(["GET", IK.refresh(hash)]);
  if (!familyId) return fail(401, "unauthorized", "Sign in again.");
  const next = `wgir1.${b64url(randomBytes(32))}`;
  const nextHash = await hmacHex("refresh", next);
  const result = await rcmd<string>(["EVAL", ROTATE, 2, IK.fam(familyId), IK.refresh(nextHash), hash, nextHash, Date.now(), REFRESH_TTL_SECONDS, familyId, REFRESH_RACE_GRACE_MS]);
  if (result === "reuse") return fail(401, "token-reused", "This sign-in was used somewhere else, so it was ended. Sign in again.");
  if (result === "race") return fail(409, "refresh-in-progress", "Use the newest refresh token.");
  if (result !== "ok") return fail(410, "revoked", "This sign-in has ended. Sign in again.");
  const loaded = await loadFamily(familyId);
  if (!loaded.ok) return loaded;
  const { fields, member } = loaded.value;
  const trip = await getTripForIdentity(fields.owner, fields.trip);
  const pro = fields.via === "email" && isProEmail(fields.email);
  return { ok: true, value: {
    tokenType: "Bearer",
    accessToken: await accessTokenFor(familyId, fields.group, member.id, pro),
    expiresIn: ACCESS_TTL_SECONDS,
    refreshToken: next,
    refreshExpiresIn: REFRESH_TTL_SECONDS,
    via: fields.via,
    participant: participantFrom(member, trip, fields.share, fields.tshare || null),
    ...(pro ? { pro: true } : {}),
  } };
}

async function loadFamily(familyId: string, expect?: { g: string; m: string }): Promise<Outcome<{ fields: FamilyFields; member: TripMember }>> {
  const [familyRaw, memberRaw] = expect
    ? await rpipe([["HGETALL", IK.fam(familyId)], ["HGET", IK.members(expect.g), expect.m]]) as [unknown, string | null]
    : [await rcmd(["HGETALL", IK.fam(familyId)]), null];
  const fields = parseHash(familyRaw) as unknown as FamilyFields;
  if (!fields.group) return fail(410, "revoked", "This sign-in has ended. Sign in again.");
  if (expect && (fields.group !== expect.g || fields.member !== expect.m)) return fail(401, "unauthorized", "Sign in again.");
  if (fields.revoked) return fail(410, "revoked", "This sign-in has ended. Sign in again.");
  let member: TripMember | null = null;
  try { member = JSON.parse((expect ? memberRaw : await rcmd<string | null>(["HGET", IK.members(fields.group), fields.member])) ?? "null"); } catch { member = null; }
  if (!member || member.status !== "active") return fail(410, "revoked", "This traveler's access was removed. Ask the organizer.");
  if (fields.via === "code" && String(member.cv) !== fields.cv) return fail(410, "revoked", "Your personal code was replaced. Enter your new code.");
  return { ok: true, value: { fields, member } };
}

function travelerOf(fields: FamilyFields, member: TripMember, familyId: string): NativeTraveler {
  const accountEmail = fields.via === "email" ? fields.email || null : null;
  const pro = isProEmail(accountEmail);
  return {
    participantId: member.id, name: member.name, role: member.role, ownerEmail: fields.owner, tripId: fields.trip,
    travelerId: member.travelerId, travelerShareId: fields.tshare || null, accountEmail,
    via: fields.via, familyId, group: fields.group,
    ...(pro ? { pro: true } : {}),
  };
}

export async function verifyAccessToken(token: string | null | undefined): Promise<Outcome<NativeTraveler & { shareAtIssue: string; expiresAt: number }>> {
  const payload = await verifyToken<{ f: string; g: string; m: string; e: number; pro?: boolean }>("wgia1", token);
  if (!payload || typeof payload.f !== "string") return fail(401, "unauthorized", "Sign in again.");
  if (payload.e * 1000 < Date.now()) return fail(401, "token-expired", "Refresh your sign-in.");
  const loaded = await loadFamily(payload.f, { g: payload.g, m: payload.m });
  if (!loaded.ok) return loaded;
  return { ok: true, value: { ...travelerOf(loaded.value.fields, loaded.value.member, payload.f), shareAtIssue: loaded.value.fields.share, expiresAt: payload.e } };
}

export function bearerOf(request: { headers: { get(name: string): string | null } }): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

/** Does this identity's trip own `shareId` (and, for a traveler, is it not someone else's door)? */
export async function mayUseShare(t: NativeTraveler, shareId: string, shareAtIssue: string): Promise<boolean> {
  if (shareId === t.travelerShareId || shareId === shareAtIssue) return true;
  const share = await resolveTripShare(shareId);
  if (!share || share.ownerEmail !== t.ownerEmail || share.tripId !== t.tripId) return false;
  if (share.travelerId && t.role === "traveler" && share.travelerId !== t.travelerId) return false;
  return true;
}

/**
 * For the native trip route (GET /api/native/v1/trips/{shareId}) and every
 * other route that accepts a bearer token: who the caller is on THIS trip.
 * 401 no/invalid/expired token · 403 a token for another trip or another
 * traveler's door · 410 sign-in revoked, code replaced or traveler removed.
 */
export async function getNativeTraveler(request: { headers: { get(name: string): string | null } }, shareId: string): Promise<NativeTravelerResult> {
  if (!travelerCodesEnabled()) return { ok: false, status: 401, error: "disabled", message: "Sign in again." };
  const token = bearerOf(request);
  if (!token) return { ok: false, status: 401, error: "unauthorized", message: "Sign in again." };
  try {
    const verified = await verifyAccessToken(token);
    if (!verified.ok) return { ok: false, status: verified.status as 401 | 410, error: verified.error, message: verified.message };
    const { shareAtIssue, expiresAt: _expires, ...traveler } = verified.value;
    void _expires;
    if (shareId && !(await mayUseShare(traveler, shareId, shareAtIssue))) return { ok: false, status: 403, error: "forbidden", message: "This sign-in is for a different trip." };
    return { ok: true, traveler };
  } catch {
    return { ok: false, status: 503, error: "unavailable", message: "Please try again." };
  }
}

export async function switchTripForNative(token: string | null, shareId: string): Promise<Outcome<NativeTokenResponse>> {
  const verified = await verifyAccessToken(token);
  if (!verified.ok) return verified;
  const account = verified.value.accountEmail;
  if (!account) return fail(403, "forbidden", "This sign-in cannot switch trips.");
  const options = await tripsForAccount(identityKey(account));
  let target = options.find((option) => option.share === shareId);
  if (!target) {
    for (const option of options) {
      if (!option.travelerId) continue;
      const trip = await getTripForIdentity(option.ownerEmail, option.tripId);
      if (trip?.shareId === shareId) { target = option; break; }
    }
  }
  if (!target) return fail(403, "forbidden", "forbidden");
  const roster = await ensureRoster(target.ownerEmail, target.tripId);
  const member = roster ? await memberForAccount(roster, identityKey(account), target.travelerId) : null;
  if (!roster || !member) return fail(403, "forbidden", "forbidden");
  const travelerShareId = member.travelerId ? await ensurePersonalTravelerShare(roster.ownerEmail, roster.tripId, member.travelerId) : null;
  const value = await tokenResponse({ group: roster.group, member, ownerEmail: roster.ownerEmail, tripId: roster.tripId, travelerShareId, share: target.share, via: "email", client: "native", accountEmail: identityKey(account) }, roster.trip);
  return { ok: true, value: { ...value, trips: options.map(({ share, title }) => ({ shareId: share, title })) } };
}

export async function revokeForNative(token: string | null, allDevices: boolean): Promise<Outcome<{ revoked: number }>> {
  const verified = await verifyAccessToken(token);
  if (!verified.ok) return verified;
  if (!allDevices) {
    await rcmd(["HSET", IK.fam(verified.value.familyId), "revoked", "self:" + Date.now()]);
    return { ok: true, value: { revoked: 1 } };
  }
  return { ok: true, value: { revoked: await revokeFamiliesOf(verified.value.group, verified.value.participantId, "self-all") } };
}

/** End every sign-in of one participant on one trip — never another trip or traveler. */
export async function revokeFamiliesOf(group: string, memberId: string, reason: string): Promise<number> {
  // Their phones stop hearing about this trip too (push-server-needs.md §6).
  await import("./fcm-notify").then((m) => m.forgetMemberTokens(group, memberId)).catch(() => undefined);
  const families = await rcmd<string[]>(["SMEMBERS", IK.famsOf(group, memberId)]);
  if (!families.length) return 0;
  const results = await rpipe(families.map((f) => ["EVAL", "if redis.call('EXISTS',KEYS[1])==1 and not redis.call('HGET',KEYS[1],'revoked') then redis.call('HSET',KEYS[1],'revoked',ARGV[1]) return 1 end return 0", 1, IK.fam(f), `${reason}:${Date.now()}`]));
  return results.filter((n) => n === 1).length;
}

/* ---- web cookies ----------------------------------------------------------- */

/** One cookie per traveler door; the white_glove_ prefix keeps it off the edge page cache. */
export async function webCookieName(travelerShareId: string): Promise<string> {
  return `white_glove_tm_${(await sha256Hex("door:" + travelerShareId)).slice(0, 16)}`;
}
export function webCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: WEB_COOKIE_SECONDS };
}
type CookieReader = { get(name: string): { value: string } | undefined; getAll?(): { name: string; value: string }[] };

/** The code-holder behind this browser for one traveler door (no Redis unless the cookie is there and signed). */
export async function webTravelerForDoor(cookies: CookieReader, travelerShareId: string): Promise<NativeTraveler | null> {
  if (!travelerCodesEnabled() || !travelerShareId) return null;
  const value = cookies.get(await webCookieName(travelerShareId))?.value;
  const payload = await verifyToken<{ f: string; g: string; m: string }>("wgiw1", value);
  if (!payload) return null;
  try {
    const loaded = await loadFamily(payload.f, { g: payload.g, m: payload.m });
    if (!loaded.ok || loaded.value.fields.tshare !== travelerShareId) return null;
    return travelerOf(loaded.value.fields, loaded.value.member, payload.f);
  } catch { return null; }
}
/** Every code identity this browser holds (for the /app trip list and a trip-wide code). */
export async function webTravelers(cookies: CookieReader): Promise<NativeTraveler[]> {
  if (!travelerCodesEnabled() || !cookies.getAll) return [];
  const out: NativeTraveler[] = [];
  for (const cookie of cookies.getAll().filter((c) => c.name.startsWith("white_glove_tm_")).slice(0, 10)) {
    const payload = await verifyToken<{ f: string; g: string; m: string }>("wgiw1", cookie.value);
    if (!payload) continue;
    try { const loaded = await loadFamily(payload.f, { g: payload.g, m: payload.m }); if (loaded.ok) out.push(travelerOf(loaded.value.fields, loaded.value.member, payload.f)); } catch { /* skip */ }
  }
  return out;
}

/**
 * The single resolver API routes use: a bearer token (native) or this door's
 * cookie (web). Returns the identity plus the grant getSharedTraveler takes.
 */
export async function requestTraveler(request: { headers: { get(name: string): string | null }; cookies?: CookieReader }, shareId: string): Promise<{ traveler: NativeTraveler | null; grant: TravelerGrant | null; failure?: NativeTravelerResult & { ok: false } }> {
  if (!travelerCodesEnabled()) return { traveler: null, grant: null };
  if (bearerOf(request)) {
    const result = await getNativeTraveler(request, shareId);
    if (!result.ok) return { traveler: null, grant: null, failure: result };
    return { traveler: result.traveler, grant: grantOf(result.traveler) };
  }
  const traveler = request.cookies ? await webTravelerForDoor(request.cookies, shareId) : null;
  return { traveler, grant: traveler ? grantOf(traveler) : null };
}
export function grantOf(t: NativeTraveler): TravelerGrant | null {
  return t.travelerId ? { ownerEmail: t.ownerEmail, tripId: t.tripId, travelerId: t.travelerId } : null;
}

/* ---- names ------------------------------------------------------------------ */

/** Rename one participant everywhere. Allowed: the participant themself, or the trip's organizer. */
export async function renameParticipant(ownerEmail: string, tripId: string, memberId: string, name: unknown): Promise<Outcome<TripMember>> {
  const clean = typeof name === "string" ? name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "";
  if (!clean) return fail(400, "bad-request", "Enter a name of up to 60 characters.");
  const group = await tripGroup(ownerEmail, tripId);
  const member = await readMember(group, memberId);
  if (!member || member.status !== "active") return fail(404, "code-not-recognized", "That person is not on this trip.");
  if (member.travelerId && !(await renameTripTraveler(ownerEmail, tripId, member.travelerId, clean))) return fail(503, "unavailable", "The name could not be saved. Please try again.");
  const next = { ...member, name: clean, updatedAt: new Date().toISOString() };
  await writeMember(group, next);
  return { ok: true, value: next };
}

/* ---- "Who are you?" ---------------------------------------------------------- */

/**
 * The active travelers for "Who are you?", in a fixed order. The members come
 * from a Redis hash, whose order is not promised and did change between
 * loads, so the names moved about on the page. Order: the trip's own traveler
 * list, then when the member was created, then the name, then the id.
 */
export function orderWhoTravelers<M extends Pick<TripMember, "id" | "travelerId" | "name" | "status" | "createdAt">>(members: M[], tripTravelers: { id: string }[]): M[] {
  const place = new Map(tripTravelers.map((t, i) => [t.id, i]));
  const rank = (m: M) => (m.travelerId !== null && place.has(m.travelerId) ? place.get(m.travelerId)! : tripTravelers.length);
  return members.filter((m) => m.travelerId && m.status === "active").sort((a, b) =>
    rank(a) - rank(b)
    || a.createdAt.localeCompare(b.createdAt)
    || a.name.localeCompare(b.name)
    || a.id.localeCompare(b.id));
}

/** First names only, for someone holding just the shared trip code. */
export async function whoIsOnTrip(shareId: string): Promise<{ title: string; travelers: { memberId: string; firstName: string; isOrganizer: boolean }[] } | null> {
  const share = await resolveTripShare(shareId);
  if (!share) return null;
  const roster = await ensureRoster(share.ownerEmail, share.tripId);
  if (!roster) return null;
  const travelers = orderWhoTravelers([...roster.members.values()], roster.trip.itinerary?.travelers ?? [])
    .map((m) => ({ memberId: m.id, firstName: firstName(m.name), isOrganizer: m.role === "organizer" }));
  return { title: roster.trip.itinerary?.title || roster.trip.name, travelers };
}

/* ---- organizer view ---------------------------------------------------------- */

export type OrganizerMemberRow = {
  id: string; travelerId: string | null; name: string; role: ParticipantRole; status: TripMember["status"];
  code: string | null; link: string | null; travelerShareId: string | null; codeIssuedAt: string | null; signIns: number;
};
export async function organizerRoster(ownerEmail: string, tripId: string): Promise<OrganizerMemberRow[] | null> {
  const roster = await ensureRoster(ownerEmail, tripId);
  if (!roster) return null;
  const members = [...roster.members.values()];
  const counts = await rpipe(members.map((m) => ["SCARD", IK.famsOf(roster.group, m.id)])) as number[];
  const rows: OrganizerMemberRow[] = [];
  for (const [i, m] of members.entries()) {
    const code = m.status === "active" ? await readIssuedCode(roster.group, m) : null;
    rows.push({
      id: m.id, travelerId: m.travelerId, name: m.name, role: m.role, status: m.status, code,
      link: code ? `${SITE_ORIGIN}/join#c=${code.replace(/-/g, "")}` : null,
      travelerShareId: m.travelerId ? roster.trip.travelerShares?.[m.travelerId] ?? null : null,
      codeIssuedAt: m.codeIssuedAt ?? null, signIns: counts[i] ?? 0,
    });
  }
  return rows;
}

/** The participant card (name, trip title, dates) for an identity already verified. */
export async function participantForTraveler(t: NativeTraveler, share: string): Promise<NativeParticipant> {
  const trip = await getTripForIdentity(t.ownerEmail, t.tripId);
  const member: TripMember = { id: t.participantId, travelerId: t.travelerId, role: t.role, name: t.name, cv: 0, status: "active", createdAt: "", updatedAt: "" };
  return participantFrom(member, trip, share, t.travelerShareId);
}
