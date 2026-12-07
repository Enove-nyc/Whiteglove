import { NextRequest } from "next/server";
import { disabledResponse, fromOutcome, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { redeemForNative } from "@/lib/traveler-identity";
import type { NativeRedeemRequest, NativeTokenResponse } from "@/types/native-identity";

/**
 * POST /api/native/v1/identity/redeem {shareId, personalCode}
 * → 200 NativeTokenResponse. Idempotent per traveler: the same code always
 * gives the same participant; each call starts its own sign-in (token family).
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<NativeRedeemRequest>(request);
    if (!body || typeof body.shareId !== "string" || !/^[A-Za-z0-9_-]{6,128}$/.test(body.shareId) || typeof body.personalCode !== "string" || body.personalCode.length > 40) {
      return identityError(400, "bad-request", "Send shareId and personalCode.");
    }
    const limited = await gate([
      { key: `ti-redeem-ip:${requesterKey(request.headers)}`, limit: 10, windowSeconds: 15 * 60 },
      { key: `ti-redeem-trip:${body.shareId}`, limit: 50, windowSeconds: 3600 },
    ]);
    if (limited) return limited;
    return fromOutcome(await redeemForNative(body.shareId, body.personalCode), (value: NativeTokenResponse) => identityJson(value));
  });
}
