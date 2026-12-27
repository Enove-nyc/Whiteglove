import type { NextRequest } from "next/server";
import { disabledResponse, fromOutcome, guarded, identityJson, readBody } from "@/lib/native-identity-http";
import { bearerOf, revokeForNative } from "@/lib/traveler-identity";
import type { NativeRevokeRequest, NativeRevokeResponse } from "@/types/native-identity";

/**
 * POST /api/native/v1/identity/revoke (Authorization: Bearer) {allDevices?}
 * Signs out this device (this token family). allDevices:true ends every
 * sign-in of this traveler on this trip — never another traveler, never
 * another trip, never the same person's other trips.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = (await readBody<NativeRevokeRequest>(request)) ?? {};
    return fromOutcome(await revokeForNative(bearerOf(request), body.allDevices === true), (value) => identityJson(value satisfies NativeRevokeResponse));
  });
}
