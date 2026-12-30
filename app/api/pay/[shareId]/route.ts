import { NextRequest, NextResponse } from "next/server";
import { accountCookieName, getSharedItineraryByShareId, getSharedTraveler, readSessionEmail, type TravelerGrant } from "@/lib/account-store";
import { requestTraveler, travelerCodesEnabled } from "@/lib/traveler-identity";
import { getBalance } from "@/lib/account-store";
import { getConnectAccount } from "@/lib/stripe-connect-store";
import { canAcceptPayments, createDestinationPaymentIntent, stripePublishableKey } from "@/lib/stripe-connect";
import { canAcceptProTestBalancePay, createProTestPaymentIntent, proStripeTestConfig } from "@/lib/pro-balance-pay";
import { paymentForUnit } from "@/lib/companion-payment";
import { emptyItinerary, travelerUnitKey, unitsOf } from "@/data/itinerary";
import { emptyTripBalance, OPEN_BALANCE_UNIT_KEY, remainingCentsFor } from "@/data/trip-payments";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";

export const dynamic = "force-dynamic";

/**
 * A traveler's own view of what they owe, and the door to actually pay it.
 *
 * PUBLIC — a client holds a share link, not an account, the same as every
 * other client-facing route. Resolves the SAME two share tokens the app
 * itself opens (a traveler-scoped /t/ link, or the whole-trip /i/ link) and
 * never trusts a unit id from the request — which unit this is paying is
 * always read off the share token, exactly the way the app decides what a
 * viewer may see.
 *
 * A WHOLE-TRIP LINK MAY ONLY PAY WHEN THE TRIP HAS EXACTLY ONE UNIT. A link
 * that is not scoped to one family has no way to know which family's balance
 * it should be paying, so a multi-family trip's own Pay button only ever
 * appears on a per-traveler link — see canPay below.
 */
/**
 * Who may pay a traveler door: the invited account (session cookie) or —
 * with personal codes on — that traveler's code holder (door cookie) or the
 * app (bearer token). Code holders have full payment access (owner, 7 Dec 2026).
 */
async function payer(request: NextRequest, shareId: string): Promise<{ viewer: string | null; grant: TravelerGrant | null; failure?: { status: number; message: string } }> {
  // Flag off: exactly today's behavior (no viewer, no grant).
  if (!travelerCodesEnabled()) return { viewer: null, grant: null };
  const viewer = request.headers.get("authorization") ? null : readSessionEmail(request.cookies.get(accountCookieName())?.value) ?? null;
  const { grant, failure } = await requestTraveler(request, shareId).catch(() => ({ grant: null, failure: undefined }));
  return { viewer, grant, failure: failure ? { status: failure.status, message: failure.message } : undefined };
}
async function resolve(shareId: string, viewer: string | null = null, grant: TravelerGrant | null = null): Promise<{ ownerEmail: string; tripId: string; unitKey: string; label: string; canPay: boolean } | null> {
  const traveler = await getSharedTraveler(shareId, viewer, grant);
  if (traveler) {
    return {
      ownerEmail: traveler.ownerEmail,
      tripId: traveler.tripId,
      unitKey: travelerUnitKey(traveler.traveler),
      label: traveler.traveler.family?.trim() || traveler.traveler.name,
      canPay: true,
    };
  }
  const shared = await getSharedItineraryByShareId(shareId);
  if (!shared || !shared.tripId) return null;
  const units = unitsOf({ ...emptyItinerary(), ...shared.itinerary });
  if (units.length !== 1) return null; // ambiguous — see the file note above
  return { ownerEmail: shared.ownerEmail, tripId: shared.tripId, unitKey: units[0].unitKey, label: units[0].label, canPay: true };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  const flood = await rateLimit(`pay-read:${shareId}`, { limit: 60, windowSeconds: 3600 });
  if (!flood.ok) return NextResponse.json({ error: "Try again shortly." }, { status: 429 });

  const who = await payer(request, shareId);
  if (who.failure) return NextResponse.json({ error: who.failure.message }, { status: who.failure.status });
  const resolved = await resolve(shareId, who.viewer, who.grant);
  // `acceptsPayments` lets a client (the native app) show a clear "not available"
  // state when this deployment has no Stripe configuration, instead of a checkout that cannot work.
  const acceptsPayments = canAcceptPayments();
  if (!resolved) return NextResponse.json({ available: false, acceptsPayments });
  const proTest = !acceptsPayments && canAcceptProTestBalancePay(resolved.ownerEmail);
  const effectiveAccepts = acceptsPayments || proTest;
  const payment = await paymentForUnit(resolved.ownerEmail, resolved.tripId, resolved.unitKey, resolved.label, shareId);
  if (!payment) return NextResponse.json({ available: false, acceptsPayments: effectiveAccepts });

  const publishableKey = proTest ? (proStripeTestConfig()?.publishableKey ?? "") : stripePublishableKey();
  return NextResponse.json({
    available: true,
    acceptsPayments: effectiveAccepts,
    ...payment,
    publishableKey,
    ...(proTest ? { testMode: true } : {}),
  });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ shareId: string }> }) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "That request did not come from this site." }, { status: 403 });
  }
  const { shareId } = await params;
  const flood = await rateLimit(`pay-action:${shareId}`, { limit: 20, windowSeconds: 3600 });
  if (!flood.ok) return NextResponse.json({ error: "Too many attempts — try again shortly." }, { status: 429 });

  const who = await payer(request, shareId);
  if (who.failure) return NextResponse.json({ error: who.failure.message }, { status: who.failure.status });
  const resolved = await resolve(shareId, who.viewer, who.grant);
  if (!resolved) return NextResponse.json({ error: "This payment link isn't available." }, { status: 404 });
  const proTest = !canAcceptPayments() && canAcceptProTestBalancePay(resolved.ownerEmail);
  if (!canAcceptPayments() && !proTest) {
    return NextResponse.json({ error: "Payments aren't set up on this trip yet.", code: "payments-off" }, { status: 503 });
  }

  const connect = proTest ? null : await getConnectAccount(resolved.ownerEmail);
  if (!proTest && !connect?.chargesEnabled) {
    return NextResponse.json({ error: "This trip isn't ready to accept payment yet." }, { status: 503 });
  }

  const balance = (await getBalance(resolved.ownerEmail, resolved.tripId)) ?? emptyTripBalance();
  const payKey = balance.splitMode === "open" ? OPEN_BALANCE_UNIT_KEY : resolved.unitKey;
  const remainingCents = remainingCentsFor(balance, payKey);
  if (remainingCents <= 0) return NextResponse.json({ error: "Nothing is owed." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { scheduleItemId?: string; amountCents?: number } | null;
  // Never trust a client-supplied amount past what is actually still owed —
  // the request may ask for less (a partial payment) but never more.
  const requested = typeof body?.amountCents === "number" && body.amountCents > 0 ? Math.round(body.amountCents) : remainingCents;
  const amountCents = Math.min(requested, remainingCents);

  // Collapse a double-submit into one PaymentIntent. Both `amountCents` are
  // clamped to `remaining` at read time, so two requests racing would each
  // mint a full-remaining intent and, once both confirmed, settle past the
  // balance. A short time-bucketed key means two clicks in the same window
  // share one intent, while a genuine later payment — a retry, a second
  // installment — falls in a new window and proceeds normally.
  const idempotencyKey = `pay:${shareId}:${payKey}:${body?.scheduleItemId ?? "open"}:${amountCents}:${Math.floor(Date.now() / 10000)}`;

  const result = proTest
    ? await createProTestPaymentIntent({
        amountCents,
        currency: balance.currency,
        ownerEmail: resolved.ownerEmail,
        tripId: resolved.tripId,
        unitKey: payKey,
        scheduleItemId: body?.scheduleItemId,
        idempotencyKey,
      })
    : await createDestinationPaymentIntent({
        amountCents,
        currency: balance.currency,
        destinationAccountId: connect!.accountId,
        ownerEmail: resolved.ownerEmail,
        tripId: resolved.tripId,
        unitKey: payKey,
        scheduleItemId: body?.scheduleItemId,
        idempotencyKey,
      });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ clientSecret: result.clientSecret, ...(proTest ? { testMode: true } : {}) });
}
