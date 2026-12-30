import type { NextRequest } from "next/server";
import { disabledResponse, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";
import { requesterKey } from "@/lib/rate-limit";
import { acceptAccountInvitation, InvitationStorageError } from "@/lib/account-invitations";
import { getSharedTraveler } from "@/lib/account-store";

export const dynamic = "force-dynamic";

/**
 * POST /api/native/v1/identity/accept-invitation
 * Accepts a /join#invite=<token> invitation using a native Bearer access token.
 * Verifies account email match and active trip membership before consuming the token.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const verified = await verifyAccessToken(bearerOf(request));
    if (!verified.ok) return identityError(verified.status, verified.error, verified.message);

    const limited = await gate([
      { key: `native-invite-accept:${requesterKey(request.headers)}`, limit: 20, windowSeconds: 15 * 60 },
    ]);
    if (limited) return limited;

    const email = verified.value.accountEmail?.trim().toLowerCase();
    if (!email) {
      return identityError(
        403,
        "account-required",
        "Sign in with your account email to accept an invitation.",
      );
    }

    const body = await readBody<{ invitationToken?: unknown }>(request);
    const invitationToken = typeof body?.invitationToken === "string" ? body.invitationToken.trim() : "";
    if (!invitationToken) {
      return identityError(400, "bad-request", "Enter an invitation token.");
    }

    let result;
    try {
      result = await acceptAccountInvitation(invitationToken, email);
    } catch (error) {
      if (error instanceof InvitationStorageError) {
        return identityError(503, "unavailable", "The invitation could not be accepted. Please try again.");
      }
      throw error;
    }

    if (result.status !== "accepted") {
      if (result.status === "mismatch") {
        return identityError(403, "identity-mismatch", "This invitation was sent to a different email address.");
      }
      if (result.status === "inactive-trip") {
        return identityError(403, "invitation-inactive", "This trip invitation is no longer available. Ask the person who invited you for a new link.");
      }
      if (result.status === "already-used") {
        return identityError(409, "invitation-used", "This invitation has already been accepted.");
      }
      return identityError(403, "invitation-invalid", "This invitation is not available. Contact White Glove for a new link.");
    }

    const shareId = result.tripShareId;
    const trip = shareId ? await getSharedTraveler(shareId, email) : null;
    return identityJson({
      ok: true,
      identity: result.identity,
      ...(shareId
        ? {
            tripShareId: shareId,
            ...(trip?.itinerary.title ? { tripTitle: trip.itinerary.title } : {}),
            next: `/t/${encodeURIComponent(shareId)}/app`,
          }
        : {}),
    });
  });
}
