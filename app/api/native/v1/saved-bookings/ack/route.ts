import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { ackSavedBooking } from "@/lib/app-feature-store";
import type { TripRouteRequest } from "@/lib/trip-route-request";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

/** POST /api/native/v1/saved-bookings/ack {code,id} → {ok:true} */
export async function POST(request: TripRouteRequest) {
  const body = await request.json().catch(() => null) as { code?: string; id?: string } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(code) || !id) return reply({ error: "Name the trip and the booking." }, 400);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error }, access.status);
  const removed = await ackSavedBooking(access.member.group, id);
  if (!removed) return reply({ error: "That booking is not saved." }, 404);
  return reply({ ok: true });
}
