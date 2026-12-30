import { NextRequest, NextResponse } from "next/server";
import { requirePro } from "@/lib/pro-request";
import { proTravelpayoutsConfigured, searchProTravelpayoutsFlights } from "@/lib/pro-travelpayouts";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const gate = await requirePro(request);
  if (!gate.ok) return gate.response;
  if (!proTravelpayoutsConfigured()) {
    return NextResponse.json({ ok: false, error: "Travelpayouts is not configured." }, { status: 503 });
  }
  const sp = new URL(request.url).searchParams;
  const origin = sp.get("origin")?.trim().toUpperCase() ?? "";
  const destination = sp.get("destination")?.trim().toUpperCase() ?? "";
  const departDate = sp.get("departDate")?.trim() ?? "";
  const returnDate = sp.get("returnDate")?.trim() || undefined;
  const currency = sp.get("currency")?.trim().toUpperCase() || "USD";
  if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination) || !DATE_RE.test(departDate)) {
    return NextResponse.json({ ok: false, error: "Provide 3-letter origin, destination and YYYY-MM-DD departDate." }, { status: 400 });
  }
  const res = await searchProTravelpayoutsFlights({ origin, destination, departDate, returnDate, currency });
  if (!res.ok) {
    return NextResponse.json({ ok: false, reason: res.reason }, { status: 502 });
  }
  return NextResponse.json({ ok: true, partner: "travelpayouts", flights: res.flights });
}
