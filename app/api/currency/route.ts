import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const CODE = /^[A-Z]{3}$/;

/** F-009: convert an amount with the European Central Bank rates published by Frankfurter. */
export async function GET(request: NextRequest) {
  const from = (request.nextUrl.searchParams.get("from") || "USD").toUpperCase();
  const to = (request.nextUrl.searchParams.get("to") || "EUR").toUpperCase();
  const amount = Number(request.nextUrl.searchParams.get("amount") || "1");
  if (!CODE.test(from) || !CODE.test(to) || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) {
    return NextResponse.json({ error: "Enter an amount and two currency codes." }, { status: 400 });
  }
  if (from === to) return NextResponse.json({ from, to, amount, converted: amount, rate: 1 });
  try {
    const response = await fetch("https://api.frankfurter.app/latest?amount=" + encodeURIComponent(String(amount)) + "&from=" + from + "&to=" + to, { cache: "no-store" });
    const data = await response.json().catch(() => null) as { rates?: Record<string, number> } | null;
    const converted = data?.rates?.[to];
    if (!response.ok || typeof converted !== "number") {
      return NextResponse.json({ error: "That conversion is not available right now." }, { status: 502 });
    }
    return NextResponse.json({ from, to, amount, converted, rate: converted / amount });
  } catch {
    return NextResponse.json({ error: "That conversion is not available right now." }, { status: 502 });
  }
}
