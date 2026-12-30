import type { NextRequest } from "next/server";
import { disabledResponse, fromOutcome, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { bearerOf, switchTripForNative } from "@/lib/traveler-identity";
import type { NativeTokenResponse } from "@/types/native-identity";

/** POST /api/native/v1/identity/switch-trip { shareId } with Bearer auth. */
export async function POST(request: NextRequest) {
  const off = disabledResponse();
  if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ shareId?: unknown }>(request);
    if (!body || typeof body.shareId !== "string" || !/^[A-Za-z0-9_-]{6,128}$/.test(body.shareId)) {
      return identityError(400, "bad-request", "Send the trip to open.");
    }
    const outcome = await switchTripForNative(bearerOf(request), body.shareId);
    if (!outcome.ok && outcome.status === 403) return identityJson({ error: "forbidden" }, 403);
    return fromOutcome(outcome, (value: NativeTokenResponse) => identityJson(value));
  });
}
