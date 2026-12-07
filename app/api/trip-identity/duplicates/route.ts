import { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson } from "@/lib/native-identity-http";
import { findDuplicates } from "@/lib/traveler-identity-merge";
import { organizerOf } from "@/lib/trip-identity-web";

/** GET ?trip=<tripId> → {candidates, roster}: chat identities that may be the same person (never merged automatically). */
export async function GET(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const who = await organizerOf(request, request.nextUrl.searchParams.get("trip"));
    if (!who.ok) return who.response as never;
    const found = await findDuplicates(who.ownerEmail, who.tripId);
    return found ? identityJson(found) : identityError(404, "code-not-recognized", "That trip was not found.");
  });
}
