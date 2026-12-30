import { NextRequest, NextResponse } from "next/server";
import { getBookingOrigin } from "@/lib/private-booking";
import { requirePro } from "@/lib/pro-request";
import { fetchProDuffelRulesQuote, proDuffelRulesConfigured } from "@/lib/pro-duffel-rules";

export const dynamic = "force-dynamic";

/**
 * F-029: Duffel change/refund rules quote.
 * Strictly private book.* host only, Pro accounts only, test mode only.
 */
export async function POST(request: NextRequest) {
  // Duffel stays strictly on the private book.* host.
  if (!getBookingOrigin(request.headers)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const gate = await requirePro(request);
  if (!gate.ok) return gate.response;

  if (!proDuffelRulesConfigured()) {
    return NextResponse.json({ ok: false, error: "Duffel test mode is not configured." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { offerId?: string; orderId?: string } | null;
  const res = await fetchProDuffelRulesQuote({ offerId: body?.offerId, orderId: body?.orderId });
  if (!res.ok) {
    const status = res.reason === "bad-request" ? 400 : res.reason === "not-found" ? 404 : 502;
    return NextResponse.json({ ok: false, reason: res.reason }, { status });
  }
  return NextResponse.json({ ok: true, quote: res.quote });
}
