import { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { issuePersonalCode, organizerRoster, renameParticipant, revokeTravelerAccess } from "@/lib/traveler-identity";
import { organizerOf } from "@/lib/trip-identity-web";

/** GET ?trip=<tripId> → {members: OrganizerMemberRow[]}. The organizer's roster with each traveler's code. */
export async function GET(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const who = await organizerOf(request, request.nextUrl.searchParams.get("trip"));
    if (!who.ok) return who.response as never;
    return identityJson({ members: await organizerRoster(who.ownerEmail, who.tripId) ?? [] });
  });
}
/**
 * POST {tripId, action, travelerId?, memberId?, name?}
 * action "issue": create or rotate a traveler's personal code (rotation ends
 *   every code-based sign-in of that traveler) → {code, link, travelerShareId}
 * action "revoke": remove the code and end all that traveler's sign-ins
 * action "rename": {memberId, name}
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ tripId?: unknown; action?: unknown; travelerId?: unknown; memberId?: unknown; name?: unknown }>(request);
    if (!body) return identityError(400, "bad-request", "That request could not be read.");
    const who = await organizerOf(request, body.tripId);
    if (!who.ok) return who.response as never;
    const travelerId = typeof body.travelerId === "string" && body.travelerId.length <= 80 ? body.travelerId : "";
    if (body.action === "issue") {
      const issued = travelerId ? await issuePersonalCode(who.ownerEmail, who.tripId, travelerId) : null;
      return issued ? identityJson({ code: issued.code, link: issued.link, travelerShareId: issued.travelerShareId, memberId: issued.member.id })
        : identityError(404, "code-not-recognized", "That traveler is not on this trip.");
    }
    if (body.action === "revoke") {
      return (travelerId && await revokeTravelerAccess(who.ownerEmail, who.tripId, travelerId)) ? identityJson({ ok: true })
        : identityError(404, "code-not-recognized", "That traveler is not on this trip.");
    }
    if (body.action === "rename") {
      if (typeof body.memberId !== "string") return identityError(400, "bad-request", "Who?");
      const renamed = await renameParticipant(who.ownerEmail, who.tripId, body.memberId, body.name);
      return renamed.ok ? identityJson({ member: { id: renamed.value.id, name: renamed.value.name } }) : identityError(renamed.status, renamed.error, renamed.message);
    }
    return identityError(400, "bad-request", "Choose issue, revoke or rename.");
  });
}
