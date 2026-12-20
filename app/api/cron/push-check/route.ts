import { NextRequest, NextResponse } from "next/server";
import { checkFcmAuth } from "@/lib/fcm";
import { bearerMatches } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/push-check, Authorization: Bearer <CRON_SECRET>.
 *
 * Production post-deploy check for server push: mints a fresh FCM access token
 * from the stored service account and sends a validate_only message to a
 * made-up device token, so no phone receives anything. authOk is true when FCM
 * accepts the credentials (400 "not a valid FCM registration token").
 * Answers statuses and counts only, never the key or the access token.
 * Fails closed when CRON_SECRET is not set.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 503, headers: { "cache-control": "no-store" } });
  if (!bearerMatches(request.headers.get("authorization"), secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  const result = await checkFcmAuth();
  return NextResponse.json(result, { status: result.authOk ? 200 : 503, headers: { "cache-control": "no-store" } });
}
