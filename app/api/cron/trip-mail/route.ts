import { bearerMatches } from "@/lib/cron-auth";
import { NextRequest, NextResponse } from "next/server";
import { runTripMailJobs } from "@/lib/trip-mail-jobs";

export const dynamic = "force-dynamic";

/**
 * Dry-run for F-005 / F-036 trip mail. ?dry=1 returns what would be sent
 * (recipients masked) and writes nothing. Live sends stay on the daily cron.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 403 });
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }
  if (request.nextUrl.searchParams.get("dry") !== "1") {
    return NextResponse.json({ error: "Use dry=1." }, { status: 400 });
  }
  const result = await runTripMailJobs(new Date(), { dryRun: true });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
