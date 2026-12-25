import { NextRequest, NextResponse } from "next/server";
import {
  accountCookieName,
  getShareKind,
  getSharedItineraryByShareId,
  getSharedTraveler,
  readSessionEmail,
  readShareOpens,
  travelerWalletKey,
} from "@/lib/account-store";
import { personalWalletScope } from "@/lib/personal-travel-wallet";
import { emptyItinerary } from "@/data/itinerary";
import { getNativeTraveler, grantOf, travelerCodesEnabled } from "@/lib/traveler-identity";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { rateLimit, requesterKey } from "@/lib/rate-limit";
import { noteShareOpened } from "@/lib/share-open-recorder";
import { tripTimeZone } from "@/lib/trip-timezone";
import { buildNativeTripResponse } from "@/lib/native-trip";
import { etagFor, etagMatches, resolveNativeShare, type NativeShareLoaders, type NativeViewer } from "@/lib/native-trip-access";
import type { NativeErrorCode } from "@/types/native-api";
import { tripHasHiddenWallet, walletHiddenFor } from "@/lib/trip-sharing";
import type { NativeTraveler } from "@/types/native-identity";

export const dynamic = "force-dynamic";

/**
 * GET /api/native/v1/trips/{shareId} — the trip, as JSON, for the native app.
 *
 * Contract: types/native-api.ts. Access: lib/native-trip-access.ts (the share
 * code is the read credential, as on the website). Shape: lib/native-trip.ts.
 *
 * Never cached by anything in between (`private, no-store`): the body carries
 * booking references. The app revalidates with If-None-Match instead.
 */

const LIMIT = { limit: 60, windowSeconds: 60 };
const NO_STORE = { "cache-control": "private, no-store, max-age=0", vary: "Authorization, Cookie" };

const loaders: NativeShareLoaders = {
  wholeTrip: (shareId, email) => getSharedItineraryByShareId(shareId, email),
  travelerTrip: (shareId, email, grant) => getSharedTraveler(shareId, email, grant),
  shareKind: (shareId) => getShareKind(shareId),
  isRevoked: async (shareId) => Boolean((await readShareOpens(shareId).catch(() => ({ revokedAt: undefined }))).revokedAt),
};

function fail(status: number, code: NativeErrorCode, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: code, code, ...extra }, { status, headers: NO_STORE });
}

/**
 * The website session cookie, and the raw bearer. The bearer is only ever
 * trusted after getNativeTraveler verifies it (GET below), and only when
 * traveler identity is on (WGI_TRAVELER_CODES=1); off, it is ignored as before.
 */
function viewerFromRequest(request: NextRequest): NativeViewer {
  const auth = request.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() || null;
  return { sessionEmail: readSessionEmail(request.cookies.get(accountCookieName())?.value) || null, bearer };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ shareId: string }> }) {
  const flood = await rateLimit(`native-trip:${requesterKey(request.headers)}`, LIMIT);
  if (!flood.ok) return fail(429, "rate_limited", { retryAfter: flood.retryAfter });

  const { shareId } = await params;
  const viewer = viewerFromRequest(request);
  let bearerTraveler: NativeTraveler | null = null;
  if (viewer.bearer && travelerCodesEnabled() && shareId !== SAMPLE_TRIP_CODE) {
    // A sent token must be good: an expired one says so (401), so the app refreshes and asks again.
    const who = await getNativeTraveler(request, shareId);
    if (!who.ok) return fail(who.status === 410 ? 410 : who.status === 403 ? 404 : 401, who.status === 410 ? "link_expired" : who.status === 403 ? "not_found" : "signin_required", { identityError: who.error });
    viewer.grant = grantOf(who.traveler);
    bearerTraveler = who.traveler;
    // The organizer signs in by email and holds no traveler door, so there is no grant. The token proves the account that owns this trip
    // (mayUseShare checked the trip), so it stands for that account's session here: the organizer's own "self" code opens (NAT-031).
    if (who.traveler.role === "organizer" && !who.traveler.travelerId && !viewer.sessionEmail) viewer.sessionEmail = who.traveler.ownerEmail;
  }
  let kind: "i" | "t" = "i";
  let ownerEmail: string | null = null;
  let itinerary;
  if (shareId === SAMPLE_TRIP_CODE) {
    itinerary = SAMPLE_ITINERARY;
  } else {
    const result = await resolveNativeShare(shareId, viewer, loaders);
    if (!result.ok) return fail(result.status, result.code);
    kind = result.share.kind;
    ownerEmail = result.share.ownerEmail;
    itinerary = { ...emptyItinerary(), ...result.share.itinerary };
    await noteShareOpened(shareId, result.share.ownerEmail);
  }

  const built = buildNativeTripResponse(itinerary, { shareId, kind, timeZone: tripTimeZone(itinerary), ownerEmail });
  if (!built) return fail(404, "not_found");
  // The signed-in traveler's own wallet (same key as the website), only for the traveler the bearer proved.
  const walletKey = viewer.grant ? await travelerWalletKey(viewer.grant).catch(() => null) : null;
  let body = walletKey ? { ...built, wallet: { key: walletKey, scope: await personalWalletScope(walletKey) } } : built;
  // hideWallet: a guest the owner hid the wallet from gets no wallet and no booking documents. The owner always sees everything.
  const reader = bearerTraveler as NativeTraveler | null;
  let hidden = false;
  if (ownerEmail && reader && reader.role !== "organizer") {
    hidden = await walletHiddenFor(ownerEmail, reader.tripId, { participantId: reader.participantId, travelerId: reader.travelerId, email: reader.accountEmail }).catch(() => false);
  } else if (ownerEmail && !reader) {
    const { resolveTripShare, normalizeId } = await import("@/lib/account-core");
    const share = await resolveTripShare(shareId).catch(() => null);
    const sessionEmail = viewer.sessionEmail ?? null;
    const isOwner = Boolean(sessionEmail && share && normalizeId(sessionEmail) === normalizeId(share.ownerEmail));
    if (share && !isOwner) {
      if (share.travelerId || sessionEmail) {
        hidden = await walletHiddenFor(share.ownerEmail, share.tripId, { travelerId: share.travelerId ?? null, email: sessionEmail }).catch(() => false);
      } else {
        hidden = await tripHasHiddenWallet(share.ownerEmail, share.tripId).catch(() => false);
      }
    }
  }
  if (hidden) {
      const { wallet: _wallet, ...rest } = body;
      void _wallet;
      const { bookingFacts: _facts, ...trip } = rest.trip;
      void _facts;
      body = { ...rest, trip };
    }
  const etag = await etagFor({ ...body, syncedAt: undefined });
  if (etagMatches(request.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, { status: 304, headers: { ...NO_STORE, etag } });
  }
  return NextResponse.json(body, { headers: { ...NO_STORE, etag } });
}
