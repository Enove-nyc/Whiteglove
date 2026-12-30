import type { NextRequest } from "next/server";
import { disabledResponse, guarded, identityJson, readBody } from "@/lib/native-identity-http";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";
import { rateLimit, requesterKey, tooManyMessage } from "@/lib/rate-limit";
import { acceptAccountInvitation, InvitationStorageError } from "@/lib/account-invitations";

export const dynamic = "force-dynamic";

function contractError(status: number, code: string, error: string, retryAfter?: number) {
  const headers: Record<string, string> = {};
  if (retryAfter) headers["Retry-After"] = String(retryAfter);
  if (status === 401) {
    headers["WWW-Authenticate"] = `Bearer realm="trip"${code === "token-expired" ? ', error="invalid_token"' : ""}`;
  }
  return identityJson(
    { error, code, ...(retryAfter ? { retryAfter } : {}) },
    status,
    headers,
  );
}

/**
 * POST /api/native/v1/invites/accept
 * Auth: Authorization: Bearer <native access token>
 * Body: { invite }
 * Returns 200 { ok: true, trip?: { shareId } } or 4xx { error, code }.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const verified = await verifyAccessToken(bearerOf(request));
    if (!verified.ok) {
      return contractError(verified.status, verified.error, verified.message);
    }

    const gate = await rateLimit(`native-invite-accept:${requesterKey(request.headers)}`, {
      limit: 20,
      windowSeconds: 15 * 60,
    });
    if (!gate.ok) {
      return contractError(429, "rate-limited", tooManyMessage(gate.retryAfter), gate.retryAfter);
    }

    const email = verified.value.accountEmail?.trim().toLowerCase();
    if (!email) {
      return contractError(
        403,
        "account-required",
        "Sign in with your account email to accept an invitation.",
      );
    }

    const body = await readBody<{ invite?: unknown }>(request);
    const invite = typeof body?.invite === "string" ? body.invite.trim() : "";
    if (!invite) {
      return contractError(400, "bad-request", "Enter an invitation token.");
    }

    let result;
    try {
      result = await acceptAccountInvitation(invite, email);
    } catch (error) {
      if (error instanceof InvitationStorageError) {
        return contractError(503, "unavailable", "The invitation could not be accepted. Please try again.");
      }
      throw error;
    }

    if (result.status !== "accepted") {
      if (result.status === "mismatch") {
        return contractError(403, "identity-mismatch", "This invitation was sent to a different email address.");
      }
      if (result.status === "inactive-trip") {
        return contractError(403, "invitation-inactive", "This trip invitation is no longer available. Ask the person who invited you for a new link.");
      }
      if (result.status === "already-used") {
        return contractError(409, "invitation-used", "This invitation has already been accepted.");
      }
      return contractError(403, "invitation-invalid", "This invitation is not available. Contact White Glove for a new link.");
    }

    return identityJson({
      ok: true,
      ...(result.tripShareId ? { trip: { shareId: result.tripShareId } } : {}),
    });
  });
}
