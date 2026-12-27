import type { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { sameOrigin } from "@/lib/secure-access";
import { participantForTraveler, renameParticipant, requestTraveler } from "@/lib/traveler-identity";
import { SHARE_SHAPE } from "@/lib/trip-identity-web";

/** GET ?share=<traveler door> → {participant, via}: who this browser (or bearer) is on that door. */
export async function GET(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const share = request.nextUrl.searchParams.get("share") ?? "";
    if (!SHARE_SHAPE.test(share)) return identityError(400, "bad-request", "Which trip?");
    const { traveler, failure } = await requestTraveler(request, share);
    if (failure) return identityError(failure.status, failure.error, failure.message);
    if (!traveler) return identityError(401, "unauthorized", "Enter your personal code.");
    return identityJson({ participant: await participantForTraveler(traveler, share), via: traveler.via });
  });
}
/** PATCH {share, name}: a traveler renames themself (the organizer can too, from the roster). */
export async function PATCH(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  if (!sameOrigin(request)) return identityError(403, "forbidden", "Please open the trip again.");
  return guarded(async () => {
    const body = await readBody<{ share?: unknown; name?: unknown }>(request);
    if (!body || typeof body.share !== "string" || !SHARE_SHAPE.test(body.share)) return identityError(400, "bad-request", "Which trip?");
    const { traveler, failure } = await requestTraveler(request, body.share);
    if (failure) return identityError(failure.status, failure.error, failure.message);
    if (!traveler) return identityError(401, "unauthorized", "Enter your personal code.");
    const renamed = await renameParticipant(traveler.ownerEmail, traveler.tripId, traveler.participantId, body.name);
    if (!renamed.ok) return identityError(renamed.status, renamed.error, renamed.message);
    return identityJson({ participant: await participantForTraveler({ ...traveler, name: renamed.value.name }, body.share) });
  });
}
