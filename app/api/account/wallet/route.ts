import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { accountCookieName, accountRecordGone, getCurrentAccountData, readSessionEmail } from "@/lib/account-store";
import {
  FILE_ID_SHAPE, MAX_WALLET_FILE_BYTES, SCOPE_SHAPE, WALLET_KINDS,
  cleanFileName, deleteWalletFile, memberWalletOwner, listWalletFiles, readWalletFile, saveWalletFile, sniffWalletType, walletAvailable,
} from "@/lib/account-wallet-store";
import { rateLimit, tooManyMessage } from "@/lib/rate-limit";
import { walletMutationAllowed } from "@/lib/wallet-cross-site";
import { requestTraveler, travelerCodesEnabled } from "@/lib/traveler-identity";
import { hiddenTripsForEmail, tripForWalletScope, walletHiddenFor } from "@/lib/trip-sharing";
import { normalizeId } from "@/lib/account-core";

export const dynamic = "force-dynamic";

/**
 * The signed-in traveler's own wallet files, kept on the account so they
 * reach a second phone. Private to that account: the trip code alone opens
 * nothing here, and the account is read from the session cookie, never from
 * anything the request names.
 */
function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function signedInEmail(): Promise<string | null> {
  const cookie = (await cookies()).get(accountCookieName())?.value;
  if (!cookie) return null;
  const account = await getCurrentAccountData(cookie);
  return account?.email || readSessionEmail(cookie) || null;
}
/**
 * Whose wallet: the website account, or — with personal codes on — the
 * traveler behind a bearer token or a door cookie for the trip the request
 * names (x-wallet-share header or ?share=). A code holder's files live on
 * their trip participant, so they follow the code to every device.
 */
async function codeWalletOwner(request: NextRequest): Promise<string | null> {
  const share = request.headers.get("x-wallet-share") ?? request.nextUrl.searchParams.get("share") ?? "";
  if (!travelerCodesEnabled() || !/^[A-Za-z0-9_-]{6,128}$/.test(share)) return null;
  const { traveler } = await requestTraveler(request, share).catch(() => ({ traveler: null }));
  if (!traveler) return null;
  return traveler.accountEmail ?? memberWalletOwner(traveler.group, traveler.participantId);
}

/**
 * GET only: the website session behind this request, and whether its account
 * was deleted. Same check as /api/account/me (PR #574 N2): a valid cookie whose
 * account record is gone is a dead session, so the visitor is signed out and
 * the cookie is cleared. An outage never counts as deleted (accountRecordGone
 * fails open), and then the old fallback to the cookie's email still applies.
 */
async function walletSession(): Promise<{ email: string | null; deleted: boolean }> {
  const cookie = (await cookies()).get(accountCookieName())?.value;
  if (!cookie) return { email: null, deleted: false };
  const account = await getCurrentAccountData(cookie);
  if (account?.email) return { email: account.email, deleted: false };
  const sessionEmail = readSessionEmail(cookie);
  if (!sessionEmail) return { email: null, deleted: false };
  if (await accountRecordGone(sessionEmail)) return { email: null, deleted: true };
  return { email: sessionEmail, deleted: false };
}


async function scopeHash(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

async function scopeBelongsToTrip(scope: string, keys: string[]): Promise<boolean> {
  if (!scope) return false;
  for (const key of keys) {
    if (!key) continue;
    if (await scopeHash(key) === scope) return true;
  }
  return false;
}

/** Signed-in guest with no share: trips this account was added to as a collaborator. */
async function walletHiddenByMembership(sessionEmail: string, scope: string): Promise<boolean> {
  const { readJson, resolveTripShare } = await import("@/lib/account-core");
  const shared = (await readJson<{ ownerEmail: string; shareId: string }[]>("white-glove:shared-with:" + normalizeId(sessionEmail)).catch(() => null)) ?? [];
  const invites = (await readJson<string[]>("white-glove:traveler-invites:" + normalizeId(sessionEmail)).catch(() => null)) ?? [];
  const entries = [
    ...shared.map((entry) => ({ ownerEmail: entry.ownerEmail, shareId: entry.shareId })),
    ...invites.filter((shareId) => typeof shareId === "string").map((shareId) => ({ ownerEmail: "", shareId })),
  ];
  const { getAccountData, withTrips } = await import("@/lib/account-core");
  const ownTrips = withTrips(await getAccountData(sessionEmail).catch(() => ({ route: [], favorites: [] }))).trips;
  let hiddenSomewhere = false;
  let matchedHidden = false;
  let matchedOwn = ownTrips.length > 0;
  for (const entry of entries) {
    if (!entry?.shareId || (entry.ownerEmail && normalizeId(entry.ownerEmail) === normalizeId(sessionEmail))) continue;
    const trip = await resolveTripShare(entry.shareId).catch(() => null);
    if (!trip || normalizeId(trip.ownerEmail) === normalizeId(sessionEmail)) continue;
    const hidden = await walletHiddenFor(trip.ownerEmail, trip.tripId, { travelerId: trip.travelerId ?? null, email: sessionEmail }).catch(() => false);
    const { getAccountData, withTrips } = await import("@/lib/account-core");
    const ownerTrip = withTrips(await getAccountData(trip.ownerEmail).catch(() => ({ route: [], favorites: [] }))).trips.find((item) => item.id === trip.tripId);
    const keys = [`trip:${entry.shareId}`, `traveler:${entry.shareId}`];
    if (ownerTrip?.shareId) keys.push(`trip:${ownerTrip.shareId}`);
    for (const [travelerId, token] of Object.entries(ownerTrip?.travelerShares ?? {})) {
      if (token) keys.push(`traveler:${token}`, `trip:${token}`);
      const wallet = ownerTrip?.travelerWalletKeys?.[travelerId];
      if (wallet) keys.push(`traveler:${wallet}`);
    }
    for (const wallet of Object.values(ownerTrip?.travelerWalletKeys ?? {})) {
      if (wallet) keys.push(`traveler:${wallet}`);
    }
    const belongs = await scopeBelongsToTrip(scope, keys);
    if (belongs && !hidden) matchedOwn = true;
    if (hidden) {
      hiddenSomewhere = true;
      if (belongs) matchedHidden = true;
    }
  }
  if (matchedHidden) return true;
  if (matchedOwn) return false;
  return hiddenSomewhere;
}

/** hideWallet: a guest the owner hid the wallet from reads nothing here for that trip. The owner always sees everything. */
async function walletHiddenFromReader(request: NextRequest, sessionEmail: string | null): Promise<boolean> {
  const share = request.headers.get("x-wallet-share") ?? request.nextUrl.searchParams.get("share") ?? "";
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(share)) {
    const scope = request.nextUrl.searchParams.get("scope") ?? "";
    // No share named: a door cookie still identifies the guest, but only for that door's own wallet scope.
    if (travelerCodesEnabled()) {
      const { webTravelers } = await import("@/lib/traveler-identity");
      const doors = await webTravelers(await cookies()).catch(() => []);
      for (const door of doors) {
        if (door.role === "organizer") continue;
        if (sessionEmail && normalizeId(sessionEmail) === normalizeId(door.ownerEmail)) continue;
        const hidden = await walletHiddenFor(door.ownerEmail, door.tripId, { participantId: door.participantId, travelerId: door.travelerId, email: door.accountEmail ?? sessionEmail }).catch(() => false);
        if (!hidden) continue;
        const { getAccountData, withTrips } = await import("@/lib/account-core");
        const ownerTrip = withTrips(await getAccountData(door.ownerEmail).catch(() => ({ route: [], favorites: [] }))).trips.find((item) => item.id === door.tripId);
        const keys = [door.travelerShareId ? `trip:${door.travelerShareId}` : "", door.travelerShareId ? `traveler:${door.travelerShareId}` : ""];
        if (ownerTrip?.shareId) keys.push(`trip:${ownerTrip.shareId}`);
        const wallet = door.travelerId ? ownerTrip?.travelerWalletKeys?.[door.travelerId] : undefined;
        if (wallet) keys.push(`traveler:${wallet}`);
        if (await scopeBelongsToTrip(scope, keys)) return true;
      }
    }
    if (!sessionEmail) return false;
    const mapped = await tripForWalletScope(scope).catch(() => null);
    if (mapped && normalizeId(sessionEmail) !== normalizeId(mapped.ownerEmail)) {
      return walletHiddenFor(mapped.ownerEmail, mapped.tripId, { email: sessionEmail }).catch(() => false);
    }
    if (mapped && normalizeId(sessionEmail) === normalizeId(mapped.ownerEmail)) return false;
    const indexed = await hiddenTripsForEmail(sessionEmail).catch(() => []);
    for (const row of indexed) {
      if (normalizeId(row.ownerEmail) === normalizeId(sessionEmail)) continue;
      const hidden = await walletHiddenFor(row.ownerEmail, row.tripId, { travelerId: row.travelerId, email: sessionEmail }).catch(() => false);
      if (!hidden) continue;
      const { getAccountData, withTrips } = await import("@/lib/account-core");
      const ownerTrip = withTrips(await getAccountData(row.ownerEmail).catch(() => ({ route: [], favorites: [] }))).trips.find((item) => item.id === row.tripId);
      const keys = [];
      if (ownerTrip?.shareId) keys.push(`trip:${ownerTrip.shareId}`);
      for (const token of Object.values(ownerTrip?.travelerShares ?? {})) if (token) keys.push(`traveler:${token}`, `trip:${token}`);
      for (const wallet of Object.values(ownerTrip?.travelerWalletKeys ?? {})) if (wallet) keys.push(`traveler:${wallet}`);
      if (scope && await scopeBelongsToTrip(scope, keys)) return true;
    }
    return walletHiddenByMembership(sessionEmail, scope);
  }
  if (!travelerCodesEnabled()) return false;
  const { traveler } = await requestTraveler(request, share).catch(() => ({ traveler: null }));
  if (traveler) {
    if (traveler.role === "organizer") return false;
    return walletHiddenFor(traveler.ownerEmail, traveler.tripId, { participantId: traveler.participantId, travelerId: traveler.travelerId, email: traveler.accountEmail ?? sessionEmail }).catch(() => false);
  }
  if (!sessionEmail) return false;
  const { resolveTripShare } = await import("@/lib/account-core");
  const trip = await resolveTripShare(share).catch(() => null);
  if (!trip || normalizeId(sessionEmail) === normalizeId(trip.ownerEmail)) return false;
  return walletHiddenFor(trip.ownerEmail, trip.tripId, { travelerId: trip.travelerId ?? null, email: sessionEmail }).catch(() => false);
}

export async function GET(request: NextRequest) {
  const scope = request.nextUrl.searchParams.get("scope") ?? "";
  const id = request.nextUrl.searchParams.get("id");
  if (!SCOPE_SHAPE.test(scope) || (id !== null && !FILE_ID_SHAPE.test(id))) return reply({ error: "Open your trip again." }, 400);
  if (!walletAvailable()) return reply({ available: false });
  const session = request.headers.get("authorization") ? { email: null, deleted: false } : await walletSession();
  const email = session.email ?? await codeWalletOwner(request);
  if (session.deleted && !email) {
    // Cleared exactly as /api/account/me clears it.
    const gone = reply({ available: true, signedIn: false });
    gone.cookies.set(accountCookieName(), "", { maxAge: 0, path: "/" });
    return gone;
  }
  if (!email) return reply({ available: true, signedIn: false });
  if (await walletHiddenFromReader(request, session.email)) return reply({ available: true, signedIn: true, files: [], hidden: true }, id === null ? 200 : 404);
  try {
    if (id === null) return reply({ available: true, signedIn: true, files: (await listWalletFiles(email, scope)) ?? [] });
    const found = await readWalletFile(email, scope, id);
    if (!found) return reply({ error: "That file is no longer in your account." }, 404);
    return new NextResponse(found.body, { headers: {
      "Content-Type": found.file.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.file.name)}`,
    } });
  } catch { return reply({ error: "Your account wallet could not be reached. Please try again." }, 503); }
}

export async function POST(request: NextRequest) {
  if (!walletMutationAllowed(request)) return reply({ error: "Please open your trip again." }, 403);
  if (!walletAvailable()) return reply({ error: "Saving to your account is not available right now." }, 503);
  const email = (request.headers.get("authorization") ? null : await signedInEmail()) ?? await codeWalletOwner(request);
  if (!email) return reply({ error: "Log in to keep wallet files on your account." }, 401);
  const limited = await rateLimit(`wallet-upload:${email}`, { limit: 30, windowSeconds: 3600 });
  if (!limited.ok) return reply({ error: tooManyMessage(limited.retryAfter) }, 429);
  const scope = request.headers.get("x-wallet-scope") ?? "";
  const id = request.headers.get("x-wallet-id") ?? "";
  const kind = decodeURIComponent(request.headers.get("x-wallet-kind") ?? "");
  let name = "";
  try { name = cleanFileName(decodeURIComponent(request.headers.get("x-wallet-name") ?? "")); } catch { name = "Travel document"; }
  const savedAt = request.headers.get("x-wallet-saved-at") ?? "";
  if (!SCOPE_SHAPE.test(scope) || !FILE_ID_SHAPE.test(id)) return reply({ error: "Open your trip again." }, 400);
  if (!(WALLET_KINDS as readonly string[]).includes(kind)) return reply({ error: "Choose a document type." }, 400);
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_WALLET_FILE_BYTES) return reply({ error: "Choose a file smaller than 15 MB." }, 413);
  const body = await request.arrayBuffer();
  if (!body.byteLength) return reply({ error: "Choose a file that contains a document." }, 400);
  if (body.byteLength > MAX_WALLET_FILE_BYTES) return reply({ error: "Choose a file smaller than 15 MB." }, 413);
  const type = sniffWalletType(new Uint8Array(body.slice(0, 12)));
  if (!type) return reply({ error: "Choose a PDF, JPG, PNG or WebP image." }, 415);
  const when = Number.isNaN(Date.parse(savedAt)) ? new Date().toISOString() : new Date(savedAt).toISOString();
  try {
    const result = await saveWalletFile(email, scope, { id, name, kind, type, savedAt: when }, body);
    return "error" in result ? reply(result, 409) : reply({ ok: true });
  } catch { return reply({ error: "The file was not saved to your account. Please try again." }, 503); }
}

export async function DELETE(request: NextRequest) {
  if (!walletMutationAllowed(request)) return reply({ error: "Please open your trip again." }, 403);
  const scope = request.nextUrl.searchParams.get("scope") ?? "";
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!SCOPE_SHAPE.test(scope) || !FILE_ID_SHAPE.test(id)) return reply({ error: "Open your trip again." }, 400);
  const email = (request.headers.get("authorization") ? null : await signedInEmail()) ?? await codeWalletOwner(request);
  if (!email) return reply({ error: "Log in to manage your account wallet." }, 401);
  try { return (await deleteWalletFile(email, scope, id)) ? reply({ ok: true }) : reply({ error: "Not available right now." }, 503); }
  catch { return reply({ error: "The file could not be removed. Please try again." }, 503); }
}
