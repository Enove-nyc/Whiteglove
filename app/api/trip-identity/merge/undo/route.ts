import { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { undoMerge } from "@/lib/traveler-identity-merge";
import { organizerOf } from "@/lib/trip-identity-web";

/** POST {tripId, mergeId} → {restored, removed, blocked}. Within 30 days. */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ tripId?: unknown; mergeId?: unknown }>(request);
    if (!body) return identityError(400, "bad-request", "That request could not be read.");
    const who = await organizerOf(request, body.tripId);
    if (!who.ok) return who.response as never;
    const result = await undoMerge(who.ownerEmail, who.tripId, body.mergeId);
    if (!result.ok) return identityError(result.status, result.status === 410 ? "revoked" : "bad-request", result.error);
    return identityJson({ restored: result.restored, removed: result.removed, blocked: result.blocked });
  });
}
