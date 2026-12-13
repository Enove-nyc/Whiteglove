import type { NextRequest } from "next/server";
import { handleTripCall } from "@/lib/trip-call-route";

export const dynamic = "force-dynamic";

/** App 2.0.4 / trip page voice calls. See lib/trip-call-route.ts. */
export async function POST(request: NextRequest) {
  return handleTripCall(request);
}
