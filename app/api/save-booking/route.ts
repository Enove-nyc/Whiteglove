import { resolveTripShare } from "@/lib/account-core";
import { tripGroup } from "@/lib/traveler-identity";
import { addSavedBooking } from "@/lib/app-feature-store";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function text(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** POST /api/save-booking {code, title, url?, date?, price?, source?, note?} from the bookmarklet and extension page. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const raw = text(body?.code, 300);
  let code = raw;
  try {
    const url = new URL(raw, "https://www.whitegloveitineraries.com");
    const match = url.pathname.match(/\/(?:i|t)\/([A-Za-z0-9_-]{6,128})/);
    if (match) code = match[1];
  } catch { /* plain code */ }
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(code)) return reply({ error: "Paste the trip link." }, 400);
  const title = text(body?.title, 160);
  if (!title) return reply({ error: "Add a booking title." }, 400);
  const share = await resolveTripShare(code);
  if (!share) return reply({ error: "That trip code is not active." }, 404);
  const group = await tripGroup(share.ownerEmail, share.tripId);
  const booking = await addSavedBooking(group, {
    title,
    url: text(body?.url, 500) || undefined,
    date: text(body?.date, 40) || undefined,
    price: text(body?.price, 40) || undefined,
    source: text(body?.source, 80) || undefined,
    note: text(body?.note, 500) || undefined,
  });
  return reply({ ok: true, id: booking.id }, 201);
}
