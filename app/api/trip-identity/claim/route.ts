import type { NextRequest } from "next/server";
import { disabledResponse, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { claimForWeb, webCookieOptions } from "@/lib/traveler-identity";
import { SHARE_SHAPE } from "@/lib/trip-identity-web";

/**
 * POST /api/trip-identity/claim {code, shareId?, memberId?}
 * The website's way in with a personal code: proves it, starts a sign-in for
 * this browser (400-day cookie for that traveler's door) and says where to go.
 * → {openPath, participant}. Several travelers can be signed in on one browser.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  if (!sameOrigin(request)) return identityError(403, "forbidden", "Please open the trip again.");
  return guarded(async () => {
    const body = await readBody<{ code?: unknown; shareId?: unknown; memberId?: unknown }>(request);
    if (!body || typeof body.code !== "string" || body.code.length > 40) return identityError(400, "bad-request", "Enter your personal code.");
    const shareId = typeof body.shareId === "string" && SHARE_SHAPE.test(body.shareId) ? body.shareId : null;
    const memberId = typeof body.memberId === "string" && /^[a-f0-9-]{32,64}$/.test(body.memberId) ? body.memberId : null;
    const limited = await gate([
      { key: `ti-redeem-ip:${requesterKey(request.headers)}`, limit: 10, windowSeconds: 15 * 60 },
      ...(shareId ? [{ key: `ti-redeem-trip:${shareId}`, limit: 50, windowSeconds: 3600 }] : []),
    ]);
    if (limited) return limited;
    const outcome = await claimForWeb(body.code, shareId, memberId);
    if (!outcome.ok) return identityError(outcome.status, outcome.error, outcome.message);
    const response = identityJson({ openPath: outcome.value.openPath, participant: outcome.value.participant });
    response.cookies.set(outcome.value.cookieName, outcome.value.cookieValue, webCookieOptions());
    return response;
  });
}
