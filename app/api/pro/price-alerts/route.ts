import { NextRequest, NextResponse } from "next/server";
import { requirePro } from "@/lib/pro-request";
import {
  buildPartnerLinkForWatch,
  evaluatePriceDrop,
  listPriceWatches,
  MAX_WATCHES_PER_ACCOUNT,
  savePriceWatches,
  type PriceWatch,
  type PriceWatchKind,
} from "@/lib/pro-price-alerts";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const gate = await requirePro(request);
  if (!gate.ok) return gate.response;
  const watches = await listPriceWatches(gate.email);
  return NextResponse.json({ ok: true, watches });
}

export async function POST(request: NextRequest) {
  const gate = await requirePro(request);
  if (!gate.ok) return gate.response;

  const body = (await request.json().catch(() => null)) as {
    tripId?: string;
    kind?: PriceWatchKind;
    label?: string;
    origin?: string;
    destination?: string;
    departDate?: string;
    returnDate?: string;
    adults?: number;
    baselinePrice?: number;
    currentPrice?: number;
    currency?: string;
  } | null;

  const kind: PriceWatchKind | null = body?.kind === "flight" || body?.kind === "hotel" ? body.kind : null;
  const tripId = body?.tripId?.trim() ?? "";
  const destination = body?.destination?.trim() ?? "";
  const departDate = body?.departDate?.trim() ?? "";
  const baselinePrice = Number(body?.baselinePrice);
  if (!kind || !tripId || !destination || !DATE_RE.test(departDate) || !Number.isFinite(baselinePrice) || baselinePrice <= 0) {
    return NextResponse.json({ ok: false, error: "Invalid price watch fields." }, { status: 400 });
  }
  const returnDate = body?.returnDate?.trim();
  if (returnDate && !DATE_RE.test(returnDate)) {
    return NextResponse.json({ ok: false, error: "Invalid returnDate." }, { status: 400 });
  }
  const origin = body?.origin?.trim().toUpperCase() || undefined;
  const currency = (body?.currency?.trim().toUpperCase() || "USD").slice(0, 3);
  const label = body?.label?.trim() || (origin ? `${origin} → ${destination}` : destination);
  const { partnerUrl, partnerLabel } = buildPartnerLinkForWatch({
    kind,
    origin,
    destination,
    departDate,
    returnDate,
    adults: body?.adults,
  });

  const existing = await listPriceWatches(gate.email);
  if (existing.length >= MAX_WATCHES_PER_ACCOUNT) {
    return NextResponse.json({ ok: false, error: "Watch limit reached." }, { status: 409 });
  }

  const nowIso = new Date().toISOString();
  const watch: PriceWatch = {
    id: crypto.randomUUID(),
    tripId,
    kind,
    label,
    origin,
    destination,
    departDate,
    returnDate,
    adults: body?.adults,
    baselinePrice,
    currency,
    lowestPrice: baselinePrice,
    partnerUrl,
    partnerLabel,
    createdAt: nowIso,
  };

  const alert =
    typeof body?.currentPrice === "number" && body.currentPrice > 0
      ? evaluatePriceDrop(watch, body.currentPrice, nowIso)
      : null;
  if (typeof body?.currentPrice === "number" && body.currentPrice > 0) {
    watch.lastPrice = body.currentPrice;
    watch.lowestPrice = Math.min(baselinePrice, body.currentPrice);
    watch.lastCheckedAt = nowIso;
  }

  await savePriceWatches(gate.email, [...existing, watch]);
  return NextResponse.json({ ok: true, watch, alert }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const gate = await requirePro(request);
  if (!gate.ok) return gate.response;
  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (!id) return NextResponse.json({ ok: false, error: "Missing id." }, { status: 400 });
  const existing = await listPriceWatches(gate.email);
  const next = existing.filter((w) => w.id !== id);
  await savePriceWatches(gate.email, next);
  return NextResponse.json({ ok: true, removed: existing.length - next.length });
}
