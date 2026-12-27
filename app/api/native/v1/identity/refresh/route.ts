import type { NextRequest } from "next/server";
import { disabledResponse, fromOutcome, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { refreshForNative } from "@/lib/traveler-identity";
import type { NativeRefreshRequest, NativeTokenResponse } from "@/types/native-identity";

/**
 * POST /api/native/v1/identity/refresh {refreshToken}
 * Rotating: the old refresh token stops working. Presenting a used one again
 * ends that sign-in only (401 token-reused); a retry within 20 s of a
 * rotation gets 409 refresh-in-progress instead, so a flaky network does not
 * sign anyone out.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<NativeRefreshRequest>(request);
    if (!body || typeof body.refreshToken !== "string") return identityError(400, "bad-request", "Send refreshToken.");
    const limited = await gate([{ key: `ti-refresh-ip:${requesterKey(request.headers)}`, limit: 120, windowSeconds: 15 * 60 }]);
    if (limited) return limited;
    return fromOutcome(await refreshForNative(body.refreshToken), (value: NativeTokenResponse) => identityJson(value));
  });
}
