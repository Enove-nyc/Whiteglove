import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { publicHealth } from "@/lib/readiness";
import { readiness } from "@/lib/readiness-data";

export const dynamic = "force-dynamic";

/**
 * What a deploy check asks before it moves traffic onto a new build.
 *
 * 503 ONLY WHEN THIS BUILD CANNOT DO ITS JOB — today that means the database
 * schema is older than the migrations this build ships, which is the one way
 * a deploy here goes wrong quietly. Everything else is reported in the detail
 * and still answers 200; see lib/readiness.ts for why a cold cache must not
 * block a deploy.
 *
 * A STRANGER GETS {"ok":true} AND NOTHING ELSE (WGI Website Tester B-17). The
 * detail names the latest database migration and says which services are
 * connected, which is a map for somebody looking for a way in. It comes back
 * only to a caller with the cron secret (Authorization: Bearer ...), the same
 * fail-closed rule as the cron routes: no secret configured means nobody gets
 * the detail. The status code is the same for everybody.
 *
 * NOTHING SECRET LEAVES EITHER WAY. Names and one-line states, never a
 * connection string, and no-store so nothing in between keeps an answer that
 * was true a minute ago.
 */
function holdsTheSecret(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !given.startsWith("Bearer ")) return false;
  // Hashed first so the two buffers are the same length whatever was sent.
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given.slice("Bearer ".length)), digest(secret));
}

export async function GET(request: NextRequest) {
  const state = await readiness();
  return NextResponse.json(holdsTheSecret(request) ? state : publicHealth(state), {
    status: state.ready ? 200 : 503,
    headers: { "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}
