/**
 * Pro-only Pay trip balances (Stripe TEST MODE ONLY).
 *
 * Reads PRO_STRIPE_TEST_SECRET_KEY and PRO_STRIPE_TEST_PUBLISHABLE_KEY from
 * WGI_CONFIG. Hard-refuses any non-test key (must start with sk_test_ and
 * pk_test_) so no real charge is ever possible without Avraham's OK.
 */

import { getWgiSetting } from "@/lib/wgi-config";
import { isProEmail } from "@/lib/pro";

type EnvMap = Record<string, string | undefined>;

export type ProStripeTestConfig = {
  secretKey: string;
  publishableKey: string;
};

/** Returns Stripe test keys ONLY when both are present and strictly test-mode. */
export function proStripeTestConfig(env?: EnvMap): ProStripeTestConfig | null {
  const secretKey = getWgiSetting("PRO_STRIPE_TEST_SECRET_KEY", env)?.trim() ?? "";
  const publishableKey = getWgiSetting("PRO_STRIPE_TEST_PUBLISHABLE_KEY", env)?.trim() ?? "";
  if (!secretKey.startsWith("sk_test_") || !publishableKey.startsWith("pk_test_")) {
    return null;
  }
  return { secretKey, publishableKey };
}

/** True iff the trip owner is Pro AND valid Stripe test keys are configured. */
export function canAcceptProTestBalancePay(ownerEmail: string | null | undefined, env?: EnvMap): boolean {
  return isProEmail(ownerEmail, env) && proStripeTestConfig(env) !== null;
}

/**
 * Create a Stripe TEST-MODE PaymentIntent for a Pro owner's trip balance.
 * Always validates sk_test_ before calling Stripe.
 */
export async function createProTestPaymentIntent(
  input: {
    amountCents: number;
    currency: string;
    ownerEmail: string;
    tripId: string;
    unitKey: string;
    scheduleItemId?: string;
    idempotencyKey: string;
  },
  options?: { env?: EnvMap; fetchImpl?: typeof fetch },
): Promise<{ clientSecret: string; paymentIntentId: string; testMode: true } | { error: string }> {
  if (!isProEmail(input.ownerEmail, options?.env)) {
    return { error: "Balance payments are not available for this account." };
  }
  const cfg = proStripeTestConfig(options?.env);
  if (!cfg) {
    return { error: "Stripe test mode is not configured." };
  }

  const params = new URLSearchParams({
    amount: String(Math.max(50, Math.round(input.amountCents))),
    currency: input.currency.toLowerCase(),
    "automatic_payment_methods[enabled]": "true",
    "metadata[mode]": "pro_test",
    "metadata[ownerEmail]": input.ownerEmail.trim().toLowerCase(),
    "metadata[tripId]": input.tripId,
    "metadata[unitKey]": input.unitKey,
  });
  if (input.scheduleItemId) params.set("metadata[scheduleItemId]", input.scheduleItemId);

  const doFetch = options?.fetchImpl ?? fetch;
  try {
    const res = await doFetch("https://api.stripe.com/v1/payment_intents", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => null)) as {
      id?: string;
      client_secret?: string;
      error?: { message?: string };
    } | null;
    if (!res.ok || !data?.client_secret || !data?.id) {
      return { error: data?.error?.message || "Could not start test payment." };
    }
    return { clientSecret: data.client_secret, paymentIntentId: data.id, testMode: true };
  } catch {
    return { error: "Could not reach Stripe test API." };
  }
}
