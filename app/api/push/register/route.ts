import { PUSH_SENDS } from "@/lib/push-sends";
import { NextRequest } from "next/server";
import { fcmConfigured } from "@/lib/fcm";
import { readRegistration, registerPushToken } from "@/lib/fcm-notify";
import { disabledResponse, gate, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";

export const dynamic = "force-dynamic";

/**
 * POST /api/push/register (Authorization: Bearer, the app's traveler token).
 * Body: {token, platform, locale, timeZone, appVersion, versionCode, settings:{enabled,
 * types:{chat, update, flight, checkin, changes, hotel, daily} }}.
 * A settings.quietHours from an older app is ignored. Upserts (traveler, token); idempotent.
 * 200 {"ok":true,"sendingEnabled":<bool>} · 400 unreadable body · 401
 * dead/missing token · 429 · 503.
 *
 * sendingEnabled (push-server-needs.md §9): true only when the
 * FCM_SERVICE_ACCOUNT_JSON secret is present and parses with its three
 * fields (fcmConfigured: a JSON.parse cached per isolate, no Google call).
 * false tells the app to say notifications aren't switched on on our servers
 * yet, instead of showing them as on.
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
    return identityJson({ ok: true, sendingEnabled: fcmConfigured(), sends: [...PUSH_SENDS] });
  });
}
