import { GET as getTrip } from "../route";
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/** GET /api/native/v1/trips/{shareId}/export — same auth as the trip payload, downloaded as JSON. */
export async function GET(request: NextRequest, context: { params: Promise<{ shareId: string }> }) {
  const response = await getTrip(request, context);
  if (response.status !== 200) return response;
  const headers = new Headers(response.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("content-disposition", 'attachment; filename="white-glove-trip.json"');
  headers.set("cache-control", "private, no-store");
  return new Response(response.body, { status: 200, headers });
}
