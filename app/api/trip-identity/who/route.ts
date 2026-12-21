import type { TripRouteRequest } from "@/lib/trip-route-request";
import { disabledResponse, gate, guarded, identityError, identityJson } from "@/lib/native-identity-http";
import { requesterKey } from "@/lib/rate-limit";
import { whoIsOnTrip } from "@/lib/traveler-identity";
import { SHARE_SHAPE } from "@/lib/trip-identity-web";

/** GET /api/trip-identity/who?share=… → {title, travelers: [{memberId, firstName}]}. First names only. */
export async function GET(request: TripRouteRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const share = request.nextUrl.searchParams.get("share") ?? "";
    if (!SHARE_SHAPE.test(share)) return identityError(400, "bad-request", "Open your trip link again.");
    const limited = await gate([{ key: `ti-who-ip:${requesterKey(request.headers)}`, limit: 60, windowSeconds: 15 * 60 }]);
    if (limited) return limited;
    const who = await whoIsOnTrip(share);
    return who ? identityJson(who) : identityError(404, "code-not-recognized", "This trip link is not active.");
  });
}
