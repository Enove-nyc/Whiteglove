import { NextRequest, NextResponse } from "next/server";
import { answerRouteTimes } from "@/lib/route-times-handler";

// Driving times for the itinerary planner, from OpenRouteService.
// These are road estimates without live traffic.

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const answer = await answerRouteTimes(request);
  return NextResponse.json(answer.body, { status: answer.status });
}
