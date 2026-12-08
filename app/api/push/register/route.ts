import { NextRequest } from "next/server";
import { readRegistration, registerPushToken } from "@/lib/fcm-notify";
import { disabledResponse, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";

export const dynamic = "force-dynamic";

/**
 * POST /api/push/register (Authorization: Bearer, the app's traveler token).
 * Body: {token, platform, locale, timeZone, appVersion, settings:{enabled,
 * types:{chat, update, flight, checkin, changes, hotel, daily},
 * quietHours:{start,end}|null}}. Upserts (traveler, token); idempotent.
 * 200 {"ok":true} · 400 unreadable body · 401 dead/missing token · 429 · 503.
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const verified = await verifyAccessToken(bearerOf(request));
    if (!verified.ok) return identityError(verified.status === 410 ? 401 : verified.status, verified.error, verified.message);
    const t = verified.value;
    const limited = await gate([{ key: `push-register:${t.group}:${t.participantId}`, limit: 30, windowSeconds: 3600 }]);
    if (limited) return limited;
    const body = await readBody<Record<string, unknown>>(request, 8192);
    const parsed = body ? readRegistration(body, t.shareAtIssue || t.travelerShareId || "") : null;
    if (!parsed) return identityError(400, "bad-request", "That notification setup could not be read.");
    await registerPushToken(t.group, t.participantId, parsed.token, parsed.registration);
    return identityJson({ ok: true });
  });
}
