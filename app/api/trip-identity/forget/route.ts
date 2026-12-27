import type { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { sameOrigin } from "@/lib/secure-access";
import { IK, rcmd, webCookieName, webTravelerForDoor } from "@/lib/traveler-identity";
import { SHARE_SHAPE } from "@/lib/trip-identity-web";

/** POST {share}: "Not you?" — ends this browser's sign-in for that door only and clears its cookie. */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  if (!sameOrigin(request)) return identityError(403, "forbidden", "Please open the trip again.");
  return guarded(async () => {
    const body = await readBody<{ share?: unknown }>(request);
    if (!body || typeof body.share !== "string" || !SHARE_SHAPE.test(body.share)) return identityError(400, "bad-request", "Which trip?");
    const traveler = await webTravelerForDoor(request.cookies, body.share);
    if (traveler) await rcmd(["HSET", IK.fam(traveler.familyId), "revoked", "forget:" + Date.now()]);
    const response = identityJson({ revoked: traveler ? 1 : 0 });
    response.cookies.set(await webCookieName(body.share), "", { path: "/", maxAge: 0 });
    return response;
  });
}
