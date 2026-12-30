import type { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { parseNativeProfile, readNativeProfile, travelerIdsForAccount, writeNativeProfile } from "@/lib/native-profile";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";

export const dynamic = "force-dynamic";

/**
 * GET and PUT /api/native/v1/profile
 * Authorization: Bearer <native access token>, checked by verifyAccessToken.
 * The profile is the signed-in account's traveler profile — the same record
 * /api/account/traveler-profile reads and writes.
 */
export async function GET(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const verified = await verifyAccessToken(bearerOf(request));
    if (!verified.ok) return identityError(verified.status, verified.error, verified.message);
    const email = verified.value.accountEmail;
    if (!email) return identityError(401, "unauthorized", "Sign in with your account.");
    return identityJson(await readNativeProfile(email, verified.value.travelerId));
  });
}

export async function PUT(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const verified = await verifyAccessToken(bearerOf(request));
    if (!verified.ok) return identityError(verified.status, verified.error, verified.message);
    const email = verified.value.accountEmail;
    if (!email) return identityError(401, "unauthorized", "Sign in with your account.");
    const body = await readBody<unknown>(request, 8192);
    const allowed = await travelerIdsForAccount(email, verified.value.travelerId);
    const parsed = parseNativeProfile(body, allowed);
    if (!parsed.ok) return identityError(400, "bad-request", "Check the home airport, seat and meal.");
    return identityJson(await writeNativeProfile(email, verified.value.travelerId, parsed.value));
  });
}
