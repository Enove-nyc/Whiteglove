/**
 * Who is asking, on one trip's group chat — shared by /api/trip-group and by
 * /api/media for the chat's photos and voice notes, so a file is readable by
 * exactly the people who can read the conversation it was posted in.
 *
 * Three ways in, the same as the chat itself: the website account cookie (an
 * organizer, or a traveler signed in with the invited email), an app's
 * Bearer token (#525), or a personal-code holder's door cookie. The last two
 * only when personal codes are on (WGI_TRAVELER_CODES=1).
 */
import { getAccountRecord, normalizeId, readSessionEmail } from "@/lib/account-core";
import { accountCookieName } from "@/lib/account-session";
import { tripChatInvite, tripChatOwned } from "@/lib/trip-chat-account-access";
import { familyChatMember, type TripGroupMember } from "@/lib/trip-group-identity";

type RequestLike = {
  headers: { get(name: string): string | null };
  cookies: { get(name: string): { value: string } | undefined };
};

export type TripGroupAccess =
  | {
      ok: true;
      member: TripGroupMember;
      family: { ownerEmail: string; tripId: string };
      /** The signed-in email behind the sender, "" for a personal code. */
      senderEmail: string;
      /** Roster names by member id. */
      nameMap: Record<string, string>;
      via: "account" | "bearer" | "door";
    }
  | { ok: false; status: number; error: string; code?: string };


const ACCESS_TTL_MS = 20_000;
const accessCache = new Map<string, { at: number; value: TripGroupAccess }>();

function accessCacheKey(request: RequestLike, code: string, names: boolean): string {
  const bearer = request.headers.get("authorization") || "";
  const cookie = request.cookies.get(accountCookieName())?.value || "";
  const door = request.headers.get("cookie") || "";
  return [code, names ? "1" : "0", bearer, cookie, door].join("|");
}

export async function resolveTripGroupAccess(request: RequestLike, code: string, options: { names?: boolean } = {}): Promise<TripGroupAccess> {
  const cacheKey = accessCacheKey(request, code, options.names !== false);
  const cached = accessCache.get(cacheKey);
  if (cached && Date.now() - cached.at < ACCESS_TTL_MS) return cached.value;
  const resolved = await resolveTripGroupAccessUncached(request, code, options);
  if (resolved.ok) {
    if (accessCache.size > 200) accessCache.clear();
    accessCache.set(cacheKey, { at: Date.now(), value: resolved });
  }
  return resolved;
}

async function resolveTripGroupAccessUncached(request: RequestLike, code: string, options: { names?: boolean } = {}): Promise<TripGroupAccess> {
  const bearer = request.headers.get("authorization");
  const account = bearer ? null : await accountForTripGroup(request.cookies.get(accountCookieName())?.value);
  const invite = account ? await tripChatInvite(code, account.email) : null;
  const personalInvite = invite?.privateInvite ? invite : null;
  const owned = account && !personalInvite ? await tripChatOwned(code, account.email) : null;
  let family: { ownerEmail: string; tripId: string } | null = personalInvite ?? owned;
  let member: TripGroupMember | null = null;
  let senderEmail = account?.email ?? "";
  let via: "account" | "bearer" | "door" = "account";
  if (family && account) {
    member = familyChatMember(
      family.ownerEmail, family.tripId, account.email,
      family.ownerEmail === account.email ? account.name || "Trip organizer" : personalInvite?.traveler.name || account.name || "Traveler",
    );
  } else if ((process.env.WGI_TRAVELER_CODES === "1")) {
    const { requestTraveler } = await import("@/lib/traveler-identity");
    const identified = await requestTraveler(request, code).catch(() => null);
    if (identified?.failure) return { ok: false, status: identified.failure.status, error: identified.failure.message, code: identified.failure.error };
    const t = identified?.traveler;
    if (t) {
      family = { ownerEmail: t.ownerEmail, tripId: t.tripId };
      member = { id: t.participantId, name: t.name, group: t.group };
      senderEmail = t.accountEmail ?? "";
      via = bearer ? "bearer" : "door";
    }
  }
  if (!family && !account) return { ok: false, status: 401, error: "Sign in with the email that received your personal trip invitation, or enter your personal code." };
  if (!family || !member) return { ok: false, status: 404, error: "Your personal trip invitation is not active. Ask the organizer for your own invitation." };
  let nameMap: Record<string, string> = {};
  if (options.names !== false && (process.env.WGI_TRAVELER_CODES === "1")) {
    // Names follow the trip's roster, so a rename shows everywhere at once.
    const { readRosterNames } = await import("@/lib/traveler-identity");
    const names = await readRosterNames(member.group).catch(() => ({} as Record<string, { name: string }>));
    if (names[member.id]) member = { ...member, name: names[member.id].name };
    nameMap = Object.fromEntries(Object.entries(names).map(([id, row]) => [id, row.name]));
  }
  return { ok: true, member, family, senderEmail, nameMap, via };
}

/** Same signed-in check as getCurrentAccountSummary (session, and the account record still exists), without reading the account's saved trips just for a name. */
async function accountForTripGroup(cookieValue?: string): Promise<{ email: string; name?: string } | null> {
  const email = readSessionEmail(cookieValue);
  if (!email) return null;
  const record = await getAccountRecord(email);
  if (!record) return null;
  return { email: normalizeId(email), name: record.name };
}
