import { NextRequest, NextResponse } from "next/server";
import { requirePro } from "@/lib/pro-request";
import { fetchProFlightStatus, proFlightAlertsConfigured } from "@/lib/pro-flight-alerts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const gate = await requirePro(request);
  if (!gate.ok) return gate.response;
  if (!proFlightAlertsConfigured()) {
    return NextResponse.json({ ok: false, error: "Live flight alerts are not configured." }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as {
    flightId?: string;
    flightNumber?: string;
    date?: string;
  } | null;
  const flightNumber = body?.flightNumber?.trim() ?? "";
  const date = body?.date?.trim() ?? "";
  const flightId = body?.flightId?.trim() || `${flightNumber}-${date}`;
  if (!flightNumber || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ ok: false, error: "Provide flightNumber and YYYY-MM-DD date." }, { status: 400 });
  }
  const res = await fetchProFlightStatus(flightId, flightNumber, date);
  if (!res.ok) {
    const status = res.reason === "budget-exhausted" ? 429 : res.reason === "not-found" ? 404 : 502;
    return NextResponse.json({ ok: false, reason: res.reason }, { status });
  }
  return NextResponse.json({ ok: true, snapshot: res.snapshot, cached: res.cached, attribution: res.attribution });
}
