import type { NextRequest } from "next/server";
import { disabledResponse, fromOutcome, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { redeemForNative } from "@/lib/traveler-identity";
import type { NativeRedeemRequest, NativeTokenResponse } from "@/types/native-identity";

/**
 * POST /api/native/v1/identity/redeem {shareId?, personalCode}
 * → 200 NativeTokenResponse. Idempotent per traveler: the same code always
 * gives the same participant; each call starts its own sign-in (token family).
 * shareId is optional (app 2.0.6, NAT-038): with only the personal code the trip is found from the code, and the
 * answer is the same (participant.trip.shareId is the traveler's own share). A shareId that is sent must still be
 * well formed and must belong to the code's trip.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<NativeRedeemRequest>(request);
    const given = body?.shareId;
    const shareId = given === undefined || given === null || given === "" ? null : given;
    if (!body || (shareId !== null && (typeof shareId !== "string" || !/^[A-Za-z0-9_-]{6,128}$/.test(shareId))) || typeof body.personalCode !== "string" || body.personalCode.length > 40) {
      return identityError(400, "bad-request", "Send your personal code (and shareId when you have the trip link).");
    }
    const limited = await gate([
      { key: `ti-redeem-ip:${requesterKey(request.headers)}`, limit: 10, windowSeconds: 15 * 60 },
      ...(shareId ? [{ key: `ti-redeem-trip:${shareId}`, limit: 50, windowSeconds: 3600 }] : []),
    ]);
    if (limited) return limited;
    return fromOutcome(await redeemForNative(shareId, body.personalCode), (value: NativeTokenResponse) => identityJson(value));
  });
}
