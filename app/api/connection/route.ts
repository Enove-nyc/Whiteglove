import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/connection — connection check for the companion app and the website.
 * No auth and no store read. The caller compares `now` with the time it last
 * saved a trip to show how fresh that copy is.
 */
export async function GET() {
  return NextResponse.json(
    { ok: true, now: new Date().toISOString() },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function HEAD() {
  return new NextResponse(null, { status: 200, headers: { "cache-control": "no-store" } });
}
