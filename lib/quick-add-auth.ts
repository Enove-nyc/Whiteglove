/**
 * WHO IS ASKING, for the quick-add routes (server spec: "the traveler's existing
 * session"). The same three ways in as /api/trip-group:
 *   - the app's Bearer access token (#525), checked against its token family;
 *   - the website's personal-code door cookie (one per traveler door);
 *   - the website account cookie (the organizer, or a traveler signed in with
 *     the invited email).
 * The same checks as lib/traveler-identity.ts and lib/trip-group-access.ts,
 * read straight from Upstash, so the routes can be answered by the Worker
 * without loading Next or the account store (free plan, 10 ms of CPU).
 */
import { parseAccountSession } from "@/lib/account-session";
import { parseCookieHeader } from "@/lib/cookie-header";
import { verifyToken } from "@/lib/identity-crypto";
import { identityKey } from "@/lib/identity";

export type QuickAddCaller = { id: string; via: "bearer" | "door" | "account"; email?: string };
export type AuthResult =
  | { ok: true; caller: QuickAddCaller }
  | { ok: false; status: 401 | 403 | 503; error: "unauthorized" | "forbidden" | "upstream_failed" };

type Family = { group: string; member: string; owner: string; trip: string; traveler: string; tshare: string; share: string; via: string; cv: string; email?: string; revoked?: string };

const codesOn = () => process.env.WGI_TRAVELER_CODES === "1";

async function pipeline(commands: (string | number)[][]): Promise<unknown[]> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("store");
  const response = await fetch(url + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("store");
  const rows = (await response.json()) as { result?: unknown; error?: string }[];
  return rows.map((row) => { if (row.error) throw new Error("store"); return row.result; });
}

function parseHash(flat: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const list = Array.isArray(flat) ? (flat as string[]) : [];
  for (let i = 0; i + 1 < list.length; i += 2) out[list[i]] = list[i + 1];
  return out;
}
const json = <T,>(raw: unknown): T | null => { try { return typeof raw === "string" ? (JSON.parse(raw) as T) : null; } catch { return null; } };

export function cookiesOf(header: string | null): Map<string, string> {
  // Decoded once, as Next does, so the account cookie's encoded email validates.
  return parseCookieHeader(header);
}

export function bearerOf(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  return match ? match[1] : null;
}

/** A token family and its member, as lib/traveler-identity.ts loadFamily checks them. */
async function loadFamily(familyId: string, expect: { g: string; m: string }): Promise<Family | null> {
  const [famRaw, memberRaw] = await pipeline([
    ["HGETALL", "white-glove:ti:fam:" + familyId],
    ["HGET", "white-glove:ti:members:" + expect.g, expect.m],
  ]);
  const fields = parseHash(famRaw) as unknown as Family;
  if (!fields.group || fields.group !== expect.g || fields.member !== expect.m || fields.revoked) return null;
  const member = json<{ status?: string; cv?: number }>(memberRaw);
  if (!member || member.status !== "active") return null;
  if (fields.via === "code" && String(member.cv) !== fields.cv) return null;
  return fields;
}

type Share = { ownerEmail: string; tripId?: string; travelerId?: string; invitedEmail?: string; kind: "trip" | "traveler" };

/** Which trip (and traveler) a share id opens: the trip's own code, or a traveler's door. */
async function resolveShare(shareId: string): Promise<Share | null> {
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(shareId)) return null;
  const [ownerRaw, travelerRaw] = await pipeline([
    ["GET", "white-glove:itinerary-share:" + shareId],
    ["GET", "white-glove:traveler-share:" + shareId],
  ]);
  const owner = json<{ ownerEmail: string }>(ownerRaw);
  if (owner?.ownerEmail) return { ownerEmail: identityKey(owner.ownerEmail), kind: "trip" };
  const rec = json<{ ownerEmail: string; tripId: string; travelerId: string; invitedEmail?: string }>(travelerRaw);
  if (rec?.ownerEmail) return { ownerEmail: identityKey(rec.ownerEmail), tripId: rec.tripId, travelerId: rec.travelerId, invitedEmail: rec.invitedEmail, kind: "traveler" };
  return null;
}

/** mayUseShare in lib/traveler-identity.ts: this identity's trip owns the share, and it is not another traveler's door. */
async function familyMayUseShare(f: Family, shareId: string): Promise<boolean> {
  if (shareId === f.tshare || shareId === f.share) return true;
  const share = await resolveShare(shareId);
  if (!share) return false;
  if (share.kind === "trip") return share.ownerEmail === identityKey(f.owner);
  if (share.ownerEmail !== identityKey(f.owner) || share.tripId !== f.trip) return false;
  if (share.travelerId && f.traveler && share.travelerId !== f.traveler) {
    // A traveler may not open another traveler's door; the organizer and co-organizers may.
    const [memberRaw] = await pipeline([["HGET", "white-glove:ti:members:" + f.group, f.member]]);
    const role = json<{ role?: string }>(memberRaw)?.role;
    if (role === "traveler" || !role) return false;
  }
  return true;
}

async function sha16(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

/** Door cookies this browser holds: the door named by the trip first, then any other (at most 10). */
async function doorFamilies(cookies: Map<string, string>, trip: string | null): Promise<Family[]> {
  const names = [...cookies.keys()].filter((n) => n.startsWith("white_glove_tm_")).slice(0, 10);
  const own = trip ? "white_glove_tm_" + (await sha16("door:" + trip)) : null;
  if (own) names.sort((a, b) => (a === own ? -1 : b === own ? 1 : 0));
  const out: Family[] = [];
  for (const name of names) {
    const payload = await verifyToken<{ f: string; g: string; m: string }>("wgiw1", cookies.get(name));
    if (!payload) continue;
    let family: Family | null;
    try { family = await loadFamily(payload.f, { g: payload.g, m: payload.m }); } catch { throw new Error("store"); }
    if (!family) continue;
    if (own && name === own && family.tshare !== trip) continue;
    out.push(family);
  }
  return out;
}

/** Does this signed-in account belong on the trip the share opens? */
async function accountOnTrip(email: string, shareId: string): Promise<boolean> {
  const share = await resolveShare(shareId);
  if (!share) return false;
  const viewer = identityKey(email);
  if (share.ownerEmail === viewer) return true;
  return share.kind === "traveler" && !!share.invitedEmail && identityKey(share.invitedEmail) === viewer;
}

/**
 * The caller of a quick-add route. "trip" is the share id the request names;
 * null for place search, which any signed-in traveler may use.
 */
export async function quickAddCaller(request: Request, trip: string | null): Promise<AuthResult> {
  const cookies = cookiesOf(request.headers.get("cookie"));
  try {
    const bearer = bearerOf(request);
    if (bearer) {
      if (!codesOn()) return { ok: false, status: 401, error: "unauthorized" };
      const payload = await verifyToken<{ f: string; g: string; m: string; e: number }>("wgia1", bearer);
      if (!payload || typeof payload.f !== "string" || payload.e * 1000 < Date.now()) return { ok: false, status: 401, error: "unauthorized" };
      const family = await loadFamily(payload.f, { g: payload.g, m: payload.m });
      if (!family) return { ok: false, status: 401, error: "unauthorized" };
      if (trip && !(await familyMayUseShare(family, trip))) return { ok: false, status: 403, error: "forbidden" };
      return { ok: true, caller: { id: family.group + ":" + family.member, via: "bearer", email: family.via === "email" && family.email ? family.email : undefined } };
    }
    if (codesOn()) {
      const families = await doorFamilies(cookies, trip);
      if (families.length) {
        if (!trip) return { ok: true, caller: { id: families[0].group + ":" + families[0].member, via: "door" } };
        for (const family of families) {
          if (await familyMayUseShare(family, trip)) return { ok: true, caller: { id: family.group + ":" + family.member, via: "door" } };
        }
        // A door of another trip, and no account: not on this trip.
        if (!parseAccountSession(cookies.get("white_glove_account"))) return { ok: false, status: 403, error: "forbidden" };
      }
    }
    const email = parseAccountSession(cookies.get("white_glove_account"));
    if (!email) return { ok: false, status: 401, error: "unauthorized" };
    if (trip && !(await accountOnTrip(email, trip))) return { ok: false, status: 403, error: "forbidden" };
    return { ok: true, caller: { id: "account:" + email, via: "account", email } };
  } catch {
    return { ok: false, status: 503, error: "upstream_failed" };
  }
}
