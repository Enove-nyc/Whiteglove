import {
  accountCookieName,
  accountRecordGone,
  getAccountData,
  getShareOwnerEmail,
  normalizeId,
  readJson,
  readSessionEmail,
  shareKey,
  travelerShareKey,
  withTrips,
} from "@/lib/account-core";
import { emptyItinerary } from "@/data/itinerary";
import { withoutAttachments } from "@/lib/attachments";
import { cookieReader } from "@/lib/light-trip-api";
import { tallyVotes } from "@/lib/trip-collaboration";
import { commentStoreAvailable, readComments } from "@/lib/trip-comment-store";
import { favoritesStoreAvailable, readSharedFavorites } from "@/lib/trip-favorites-store";
import { may, readCollaborators, roleOf } from "@/lib/trip-roles";
import { readVotes, voteStoreAvailable } from "@/lib/trip-votes-store";

/**
 * Light GET paths for the four shared-itinerary collaboration endpoints:
 *   - /api/account/itinerary/comments
 *   - /api/account/itinerary/shared
 *   - /api/account/itinerary/votes
 *   - /api/account/itinerary/favorites
 *
 * Answered by the Worker without starting Next or importing lib/account-store.ts
 * (free plan: 10 ms CPU). Exact same auth, deleted-account cookie clearing,
 * status codes, headers and JSON bodies as the Next route handlers.
 */

function json(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers({ "content-type": "application/json" });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function clearedSignedOut(): Response {
  const headers = new Headers({ "content-type": "application/json" });
  headers.append("set-cookie", accountCookieName() + "=; Path=/; Max-Age=0");
  return new Response(JSON.stringify({ error: "Please sign in first." }), { status: 401, headers });
}

async function shareKindLight(shareId: string): Promise<"self" | "client" | null> {
  const rec = await readJson<{ ownerEmail?: unknown; kind?: unknown }>(shareKey(shareId));
  if (!rec?.ownerEmail) return null;
  return rec.kind === "self" ? "self" : "client";
}

async function tripAccessForLight(ownerEmail: string, asker: string | null) {
  const owner = normalizeId(ownerEmail);
  const collaborators = readCollaborators((await getAccountData(owner)).itineraryCollaborators);
  const who = asker ? normalizeId(asker) : null;
  const at = { owner, asker: who, collaborators };
  return {
    role: who && who === owner ? ("owner" as const) : roleOf(who, collaborators),
    canView: may("view", at),
    canComment: may("comment", at),
    canEdit: may("edit", at),
  };
}

async function tripAccessByCodeLight(code: string, asker: string) {
  const viewer = normalizeId(asker);
  const door = await readJson<{ ownerEmail: string; tripId: string; travelerId: string; invitedEmail?: string; personal?: boolean }>(
    travelerShareKey(code),
  );
  if (door && (!door.invitedEmail || viewer === door.ownerEmail || viewer === door.invitedEmail)) {
    const data = await getAccountData(door.ownerEmail);
    const trip = withTrips(data).trips.find((t) => t.id === door.tripId);
    const traveler = trip?.itinerary.travelers?.find((p) => p.id === door.travelerId);
    const personal = Boolean(door.invitedEmail || door.personal);
    if (
      trip &&
      traveler &&
      trip.travelerShares?.[traveler.id] === code &&
      (!door.invitedEmail || normalizeId(traveler.email ?? "") === door.invitedEmail) &&
      (door.invitedEmail || viewer === door.ownerEmail || viewer === normalizeId(traveler.email ?? "")) &&
      personal &&
      Boolean(trip.travelerPublication) &&
      traveler.participantRole === "co-organizer" &&
      normalizeId(traveler.email ?? "") === viewer
    ) {
      return {
        owner: door.ownerEmail,
        tripId: trip.id,
        itinerary: trip.itinerary,
        personal: true,
        access: { role: "editor" as const, canView: true, canComment: true, canEdit: true },
      };
    }
  }

  const share = await readJson<{ ownerEmail: string; kind?: string }>(shareKey(code));
  const ownerEmail = share?.ownerEmail;
  if (!ownerEmail || (share.kind === "self" && viewer !== ownerEmail)) return null;
  const data = await getAccountData(ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.shareId === code);
  if (!trip) return null;
  const collaborators = readCollaborators(trip.collaborators);
  const at = { owner: ownerEmail, asker: viewer, collaborators };
  if (!may("view", at)) return null;
  return {
    owner: ownerEmail,
    tripId: trip.id,
    itinerary: trip.itinerary,
    personal: false,
    access: {
      role: at.owner === at.asker ? ("owner" as const) : roleOf(at.asker, collaborators),
      canView: true,
      canComment: may("comment", at),
      canEdit: may("edit", at),
    },
  };
}

async function resolveStandardShareAccess(
  request: Request,
  available: boolean,
  unavailableError: string,
): Promise<{ owner: string; asker: string; canComment: boolean } | { error: Response }> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const sessionEmail = readSessionEmail(cookies.get(accountCookieName())?.value);
  if (sessionEmail && (await accountRecordGone(sessionEmail))) {
    return { error: clearedSignedOut() };
  }
  const shareId = new URL(request.url).searchParams.get("share")?.trim();
  if (!shareId) return { error: json({ error: "Name the trip." }, 400) };
  if (!available) return { error: json({ error: unavailableError }, 503) };
  if (!sessionEmail) return { error: json({ error: "Please sign in first." }, 401) };

  const owner = await getShareOwnerEmail(shareId);
  if (owner && owner !== sessionEmail && (await shareKindLight(shareId)) === "self") {
    return { error: json({ error: "That trip is not here." }, 404) };
  }
  if (!owner) return { error: json({ error: "That trip is not here." }, 404) };

  const tripAccess = await tripAccessByCodeLight(shareId, sessionEmail);
  if (tripAccess) return { owner: tripAccess.owner, asker: sessionEmail, canComment: tripAccess.access.canComment };
  const access = await tripAccessForLight(owner, sessionEmail);
  if (!access.canView) return { error: json({ error: "That trip is not here." }, 404) };
  return { owner, asker: sessionEmail, canComment: access.canComment };
}

export async function serveAccountCommentsGet(request: Request): Promise<Response> {
  const found = await resolveStandardShareAccess(request, commentStoreAvailable(), "Notes are unavailable at the moment.");
  if ("error" in found) return found.error;
  return json(
    { comments: await readComments(found.owner), canComment: found.canComment, you: found.asker },
    200,
    { "cache-control": "private, no-store" },
  );
}

export async function serveAccountVotesGet(request: Request): Promise<Response> {
  const found = await resolveStandardShareAccess(request, voteStoreAvailable(), "Voting is unavailable at the moment.");
  if ("error" in found) return found.error;
  const votes = await readVotes(found.owner);
  const targets = [...new Set(votes.map((v) => v.targetId))];
  const tallies = Object.fromEntries(targets.map((id) => [id, tallyVotes(votes, id)]));
  return json(
    { votes, tallies, canVote: found.canComment, you: found.asker },
    200,
    { "cache-control": "private, no-store" },
  );
}

export async function serveAccountFavoritesGet(request: Request): Promise<Response> {
  const found = await resolveStandardShareAccess(request, favoritesStoreAvailable(), "Shared favorites are unavailable at the moment.");
  if ("error" in found) return found.error;
  return json(
    { favorites: await readSharedFavorites(found.owner), canEdit: found.canComment, you: found.asker },
    200,
    { "cache-control": "private, no-store" },
  );
}

export async function serveAccountSharedGet(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const sessionEmail = readSessionEmail(cookies.get(accountCookieName())?.value);
  if (sessionEmail && (await accountRecordGone(sessionEmail))) {
    return clearedSignedOut();
  }
  const shareId = new URL(request.url).searchParams.get("share")?.trim();
  if (!shareId) return json({ error: "Name the trip." }, 400);
  if (!sessionEmail) {
    const cookie = request.headers.get("cookie") || "";
    if (!cookie.includes("white_glove_tm_")) return json({ error: "Please sign in first." }, 401);
    // A code-only co-organizer has a door cookie and no account session.
    // The Next route already accepts that door; the light path cannot.
    const { GET } = await import("@/app/api/account/itinerary/shared/route");
    return (await GET(request as never)) as Response;
  }

  const found = await tripAccessByCodeLight(shareId, sessionEmail);
  if (!found) return json({ error: "That trip is not here." }, 404);
  const itinerary = found.personal
    ? {
        ...emptyItinerary(),
        title: found.itinerary.title,
        startDate: found.itinerary.startDate,
        endDate: found.itinerary.endDate,
        updatedAt: found.itinerary.updatedAt,
        activities: found.itinerary.activities
          .filter((a) => !a.unitKey)
          .map(({ id, name, date, startTime, durationMins, order, address }) => ({
            id,
            name,
            date,
            startTime,
            durationMins,
            order,
            address,
          })),
      }
    : found.itinerary;
  return json(
    {
      itinerary: withoutAttachments(itinerary),
      role: found.access.role,
      canComment: found.access.canComment,
      canEdit: found.access.canEdit,
    },
    200,
    { "cache-control": "private, no-store" },
  );
}
