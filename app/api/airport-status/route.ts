import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** N-05: read the FAA airport status feed and return delays for one US airport. */
export async function GET(request: NextRequest) {
  const airport = (request.nextUrl.searchParams.get("airport") || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(airport)) return NextResponse.json({ error: "Enter a three-letter US airport code." }, { status: 400 });
  try {
    const response = await fetch("https://nasstatus.faa.gov/api/airport-status-information", { cache: "no-store" });
    const xml = await response.text();
    if (!response.ok) return NextResponse.json({ error: "Airport status is not available right now." }, { status: 502 });
    const blocks = xml.split("<Airport>").slice(1);
    const match = blocks.find((block) => block.includes("<ARPT>" + airport + "</ARPT>"));
    if (!match) return NextResponse.json({ airport, status: "No delay or ground stop is listed for this airport." });
    const reasons = [...match.matchAll(/<Reason>([^<]*)<\/Reason>/g)].map((m) => m[1]).filter(Boolean);
    const types = [...match.matchAll(/<Type>([^<]*)<\/Type>/g)].map((m) => m[1]).filter(Boolean);
    return NextResponse.json({
      airport,
      status: types.length ? types.join(", ") : "A delay is listed for this airport.",
      reasons,
    });
  } catch {
    return NextResponse.json({ error: "Airport status is not available right now." }, { status: 502 });
  }
}
