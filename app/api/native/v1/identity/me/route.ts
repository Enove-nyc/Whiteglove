import type { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson } from "@/lib/native-identity-http";
import { bearerOf, participantForTraveler, verifyAccessToken } from "@/lib/traveler-identity";
import type { NativeMeResponse } from "@/types/native-identity";

/** GET /api/native/v1/identity/me (Authorization: Bearer) → {participant, via, accessExpiresAt}. */
export async function GET(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const verified = await verifyAccessToken(bearerOf(request));
    if (!verified.ok) return identityError(verified.status, verified.error, verified.message);
    const t = verified.value;
    return identityJson({
      participant: await participantForTraveler(t, t.shareAtIssue),
      via: t.via,
      accessExpiresAt: new Date(t.expiresAt * 1000).toISOString(),
      ...(t.pro ? { pro: true } : {}),
    } satisfies NativeMeResponse);
  });
}
