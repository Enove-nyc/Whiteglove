import { NextRequest, NextResponse } from "next/server";
import { getAttachmentFor } from "@/lib/attachment-store";
import { cookies } from "next/headers";
import { accountCookieName, getCurrentAccountSummary, readSessionEmail, getSharedTraveler, getSharedItineraryByShareId } from "@/lib/account-store";
import { sharedAttachmentIds, sharedTripPictures } from "@/lib/attachments";
import { rateLimit, requesterKey, tooManyMessage } from "@/lib/rate-limit";
import { requestTraveler, travelerCodesEnabled } from "@/lib/traveler-identity";
import { tripHasHiddenWallet, walletHiddenFor } from "@/lib/trip-sharing";
import { normalizeId } from "@/lib/account-core";

export const dynamic = "force-dynamic";

/**
 * A boarding pass, for the person actually boarding.
 *
 * WHY THIS EXISTS AT ALL. Attachments are served only to the account that
 * uploaded them, which is right for somebody planning their own trip and wrong
 * for every trip an adviser plans: the adviser attaches the pass, and the
 * client — the one standing at the gate — could not open it. This is the one
 * door out of that account, and it is a narrow one.
 *
 * THREE THINGS ARE CHECKED, AND ALL THREE HAVE TO HOLD. The code must be a
 * real share token; the file must be referenced by THAT trip's own itinerary;
 * and the adviser must have marked that file shared. A token opens the trip it
 * belongs to and nothing else, so a file on somebody else's trip is not
 * reachable even with a valid code, and a file the adviser kept internal is
 * not reachable even on the right trip.
 *
 * THE OWNER IS WHO THE STORE IS ASKED AS. The file belongs to the adviser's
 * account, and getAttachmentFor checks that owner — so this route hands it the
 * owner it just resolved from the token rather than trusting anything in the
 * request. Nothing here can be pointed at another account's files.
 *
 * THE SAME ANSWER FOR "NOT THERE" AND "NOT YOURS", so asking tells nobody
 * whether a document exists.
 */

const LIMIT = { limit: 30, windowSeconds: 60 };

export async function GET(request: NextRequest, { params }: { params: Promise<{ shareId: string }> }) {
  const flood = await rateLimit(`trip-file:${requesterKey(request.headers)}`, LIMIT);
  if (!flood.ok) return NextResponse.json({ error: tooManyMessage(flood.retryAfter) }, { status: 429 });

  const { shareId } = await params;
  const id = request.nextUrl.searchParams.get("id");
  if (!shareId || !id) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const wholeTrip = await getSharedItineraryByShareId(shareId, readSessionEmail((await cookies()).get(accountCookieName())?.value));
  const viewer = wholeTrip ? null : await getCurrentAccountSummary((await cookies()).get(accountCookieName())?.value);
  let invite = viewer ? await getSharedTraveler(shareId, viewer.email) : null;
  // A personal-code holder (door cookie) or the app (bearer token) opens their own door's files.
  if (!wholeTrip && !invite?.privateInvite && travelerCodesEnabled()) {
    const { grant, failure } = await requestTraveler(request, shareId).catch(() => ({ grant: null, failure: undefined }));
    if (failure) return NextResponse.json({ error: failure.message }, { status: failure.status, headers: { "cache-control": "private, no-store" } });
    if (grant) invite = (await getSharedTraveler(shareId, undefined, grant)) ?? invite;
  }
  const shared = wholeTrip ?? invite;
  if (!shared) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const pictures = wholeTrip ? sharedTripPictures(wholeTrip.itinerary) : invite?.pictures;
  const isPicture = pictures?.cover === id || pictures?.photos.some((photo) => photo.id === id);
  // hideWallet: documents are closed to a guest the owner hid the wallet from. The owner always sees everything.
  if (!isPicture && shared.tripId) {
    const sessionEmail = readSessionEmail((await cookies()).get(accountCookieName())?.value);
    const door = travelerCodesEnabled() ? (await requestTraveler(request, shareId).catch(() => null))?.traveler ?? null : null;
    const readerEmail = sessionEmail ?? door?.accountEmail ?? null;
    const isOwner = Boolean(readerEmail && normalizeId(readerEmail) === normalizeId(shared.ownerEmail)) || door?.role === "organizer";
    if (!isOwner) {
      const travelerId = door?.travelerId ?? (invite?.privateInvite ? invite.traveler.id : null);
      const identified = Boolean(door?.participantId || travelerId || readerEmail);
      const hidden = identified
        ? await walletHiddenFor(shared.ownerEmail, shared.tripId, {
            participantId: door?.participantId ?? null,
            travelerId,
            email: readerEmail,
          }).catch(() => false)
        : await tripHasHiddenWallet(shared.ownerEmail, shared.tripId).catch(() => false);
      if (hidden) return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
  }
  const travelerId = invite?.privateInvite ? invite.traveler.id : undefined;
  const isDocument = sharedAttachmentIds(shared.itinerary, travelerId).has(id) &&
    (!invite || sharedAttachmentIds(invite.currentItinerary, travelerId).has(id));
  if (!isPicture && !isDocument) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const file = await getAttachmentFor(id, shared.ownerEmail);
  if (!file || (isPicture && (file.kind !== "photo" || !file.contentType.startsWith("image/")))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const buffer = Buffer.from(file.data, "base64");
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "content-type": file.contentType || "application/octet-stream",
      // Never cached by anything in between, and never left on a shared
      // phone's disk — the same handling the account's own route gives it.
      "cache-control": "private, no-store, max-age=0",
      // `attachment`, not `inline`: inside the installed app the WebView has no
      // PDF renderer and no new-tab model, so an inline PDF opened as a blank
      // page or nothing at all. As an attachment the OS hands it to the system
      // viewer / download manager, which every phone has.
      "content-disposition": `${isPicture ? "inline" : "attachment"}; filename="${file.name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"`,
      "x-content-type-options": "nosniff",
      // A PDF that could run script would run it on this origin. Nothing in a
      // boarding pass needs to.
      "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      "referrer-policy": "no-referrer",
      // A trip link is not a search result and neither is a pass behind it.
      "x-robots-tag": "noindex, nofollow",
    },
  });
}
