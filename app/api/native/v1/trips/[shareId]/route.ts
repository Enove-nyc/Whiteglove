import { NextRequest, NextResponse } from "next/server";
import {
  accountCookieName,
  getShareKind,
  getSharedItineraryByShareId,
  getSharedTraveler,
  readSessionEmail,
  readShareOpens,
} from "@/lib/account-store";
import { emptyItinerary } from "@/data/itinerary";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { rateLimit, requesterKey } from "@/lib/rate-limit";
import { noteShareOpened } from "@/lib/share-open-recorder";
import { tripTimeZone } from "@/lib/trip-timezone";
import { buildNativeTripResponse } from "@/lib/native-trip";
import { etagFor, etagMatches, resolveNativeShare, type NativeShareLoaders, type NativeViewer } from "@/lib/native-trip-access";
import type { NativeErrorCode } from "@/types/native-api";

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
  travelerTrip: (shareId, email) => getSharedTraveler(shareId, email),
  shareKind: (shareId) => getShareKind(shareId),
  isRevoked: async (shareId) => Boolean((await readShareOpens(shareId).catch(() => ({ revokedAt: undefined }))).revokedAt),
};

function fail(status: number, code: NativeErrorCode, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: code, code, ...extra }, { status, headers: NO_STORE });
}

/**
 * IDENTITY HOOK. Bearer tokens are read here and handed on, but nothing
 * trusts them until identity ships (types/native-api.ts: one token family per
 * traveler per trip).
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
  let kind: "i" | "t" = "i";
  let itinerary;
  if (shareId === SAMPLE_TRIP_CODE) {
    itinerary = SAMPLE_ITINERARY;
  } else {
    const result = await resolveNativeShare(shareId, viewerFromRequest(request), loaders);
    if (!result.ok) return fail(result.status, result.code);
    kind = result.share.kind;
    itinerary = { ...emptyItinerary(), ...result.share.itinerary };
    await noteShareOpened(shareId, result.share.ownerEmail);
  }

  const body = buildNativeTripResponse(itinerary, { shareId, kind, timeZone: tripTimeZone(itinerary) });
  if (!body) return fail(404, "not_found");
  const etag = await etagFor({ ...body, syncedAt: undefined });
  if (etagMatches(request.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, { status: 304, headers: { ...NO_STORE, etag } });
  }
  return NextResponse.json(body, { headers: { ...NO_STORE, etag } });
}
