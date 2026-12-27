import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { savedBookingsResponseBody } from "@/lib/app-feature-store";
import type { TripRouteRequest } from "@/lib/trip-route-request";

export const dynamic = "force-dynamic";
const CODE_RE = /^[A-Za-z0-9_-]{6,128}$/;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

/** GET /api/native/v1/saved-bookings?code= → {bookings:[...]} */
export async function GET(request: TripRouteRequest) {
  const code = (new URL(request.url).searchParams.get("code") ?? "").trim();
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error }, access.status);
  const body = await savedBookingsResponseBody(access.member.group);
  return new Response(body, { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" } });
}
