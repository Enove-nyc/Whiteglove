/**
 * GET /api/account/wallet without Next cookies() or the Next server.
 * Same answers as app/api/account/wallet/route.ts for a signed-in account
 * or a personal-code holder.
 */
import { accountCookieName, getAccountRecord, normalizeId, readSessionEmail } from "./account-core";
import {
  FILE_ID_SHAPE, SCOPE_SHAPE, listWalletFiles, memberWalletOwner, readWalletFile, walletAvailable,
} from "./account-wallet-store";
import { cookieReader } from "./cookie-reader";
import { requestTraveler, travelerCodesEnabled } from "./traveler-identity";
import { walletHiddenFor } from "./trip-sharing";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function sessionEmail(request: Request): Promise<{ email: string | null; deleted: boolean }> {
  const cookie = cookieReader(request.headers.get("cookie")).get(accountCookieName())?.value;
  if (!cookie) return { email: null, deleted: false };
  const email = readSessionEmail(cookie);
  if (!email) return { email: null, deleted: false };
  const record = await getAccountRecord(email);
  if (record) return { email: record.email || email, deleted: false };
  return { email, deleted: false };
}

async function codeOwner(request: Request): Promise<string | null> {
  const url = new URL(request.url);
  const share = request.headers.get("x-wallet-share") ?? url.searchParams.get("share") ?? "";
  if (!travelerCodesEnabled() || !/^[A-Za-z0-9_-]{6,128}$/.test(share)) return null;
  const { traveler } = await requestTraveler(request as never, share).catch(() => ({ traveler: null }));
  if (!traveler) return null;
  return traveler.accountEmail ?? memberWalletOwner(traveler.group, traveler.participantId);
}

export async function serveLightAccountWalletGet(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") ?? "";
  const id = url.searchParams.get("id");
  if (!SCOPE_SHAPE.test(scope) || (id !== null && !FILE_ID_SHAPE.test(id))) return reply({ error: "Open your trip again." }, 400);
  if (!walletAvailable()) return reply({ available: false });
  const session = request.headers.get("authorization") ? { email: null, deleted: false } : await sessionEmail(request);
  const email = session.email ?? await codeOwner(request);
  if (!email) return reply({ available: true, signedIn: false });
  const share = request.headers.get("x-wallet-share") ?? url.searchParams.get("share") ?? "";
  if (/^[A-Za-z0-9_-]{6,128}$/.test(share) && travelerCodesEnabled()) {
    const { traveler } = await requestTraveler(request as never, share).catch(() => ({ traveler: null }));
    if (traveler && traveler.role !== "organizer") {
      const hidden = await walletHiddenFor(traveler.ownerEmail, traveler.tripId, { participantId: traveler.participantId, travelerId: traveler.travelerId, email: traveler.accountEmail ?? session.email }).catch(() => false);
      if (hidden) return reply({ available: true, signedIn: true, files: [], hidden: true }, id === null ? 200 : 404);
    } else if (session.email && traveler && normalizeId(session.email) !== normalizeId(traveler.ownerEmail)) {
      const hidden = await walletHiddenFor(traveler.ownerEmail, traveler.tripId, { travelerId: traveler.travelerId, email: session.email }).catch(() => false);
      if (hidden) return reply({ available: true, signedIn: true, files: [], hidden: true }, id === null ? 200 : 404);
    }
  }
  try {
    if (id === null) return reply({ available: true, signedIn: true, files: (await listWalletFiles(email, scope)) ?? [] });
    const found = await readWalletFile(email, scope, id);
    if (!found) return reply({ error: "That file is no longer in your account." }, 404);
    return new Response(found.body, { headers: {
      "Content-Type": found.file.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.file.name)}`,
    } });
  } catch {
    return reply({ error: "Your account wallet could not be reached. Please try again." }, 503);
  }
}
