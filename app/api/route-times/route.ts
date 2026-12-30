import { NextRequest, NextResponse } from "next/server";
import { answerRouteTimes } from "@/lib/route-times-handler";

// Driving times for the itinerary planner, from OpenRouteService.
// These are road estimates without live traffic.

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const answer = await answerRouteTimes(request);
  const headers = answer.status === 200 && "cache" in answer ? { "x-wgi-route-cache": answer.cache } : undefined;
  return NextResponse.json(answer.body, { status: answer.status, headers });
}
