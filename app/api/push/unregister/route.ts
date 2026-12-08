import { NextRequest } from "next/server";
import { fcmConfigured } from "@/lib/fcm";
import { unregisterPushToken } from "@/lib/fcm-notify";
import { disabledResponse, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";

export const dynamic = "force-dynamic";

/**
 * POST /api/push/unregister (Authorization: Bearer) {token}
 * → 200 {"ok":true,"sendingEnabled":<bool>}, even when that token was already
 * gone. 401 only for a missing/dead Bearer. sendingEnabled is the same field
 * as on /api/push/register (fcmConfigured, push-server-needs.md §9).
 */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const verified = await verifyAccessToken(bearerOf(request));
    if (!verified.ok) return identityError(verified.status === 410 ? 401 : verified.status, verified.error, verified.message);
    const body = await readBody<{ token?: unknown }>(request, 8192);
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    if (token && token.length <= 4096) await unregisterPushToken(verified.value.group, verified.value.participantId, token);
    return identityJson({ ok: true, sendingEnabled: fcmConfigured() });
  });
}
