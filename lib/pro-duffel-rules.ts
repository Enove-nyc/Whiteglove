/**
 * Pro-only Duffel change/refund rules quote (F-029), strictly on the private
 * book.* host and strictly in TEST MODE.
 *
 * Reads PRO_DUFFEL_TEST_TOKEN from WGI_CONFIG and refuses any token that does
 * not start with "duffel_test_". Never confirms a cancellation or charge.
 */

import { getWgiSetting } from "@/lib/wgi-config";

type EnvMap = Record<string, string | undefined>;

export type DuffelRuleItem = {
  allowed: boolean;
  penaltyAmount: string | null;
  penaltyCurrency: string | null;
};

export type DuffelRulesQuote = {
  source: "offer" | "order";
  id: string;
  testMode: true;
  changeBeforeDeparture: DuffelRuleItem;
  refundBeforeDeparture: DuffelRuleItem;
  totalAmount?: string;
  totalCurrency?: string;
  summary: string;
};

type RawCondition = {
  allowed?: boolean;
  penalty_amount?: string | null;
  penalty_currency?: string | null;
};

type RawDuffelConditions = {
  change_before_departure?: RawCondition | null;
  refund_before_departure?: RawCondition | null;
};

export function proDuffelTestToken(env?: EnvMap): string | null {
  const token = getWgiSetting("PRO_DUFFEL_TEST_TOKEN", env)?.trim() ?? "";
  return token.startsWith("duffel_test_") ? token : null;
}

export function proDuffelRulesConfigured(env?: EnvMap): boolean {
  return proDuffelTestToken(env) !== null;
}

function mapRule(raw?: RawCondition | null): DuffelRuleItem {
  return {
    allowed: Boolean(raw?.allowed),
    penaltyAmount: typeof raw?.penalty_amount === "string" ? raw.penalty_amount : null,
    penaltyCurrency: typeof raw?.penalty_currency === "string" ? raw.penalty_currency : null,
  };
}

function summarizeRules(change: DuffelRuleItem, refund: DuffelRuleItem): string {
  const parts: string[] = [];
  if (refund.allowed) {
    parts.push(
      refund.penaltyAmount && refund.penaltyCurrency
        ? `Refundable before departure (${refund.penaltyCurrency} ${refund.penaltyAmount} fee)`
        : "Refundable before departure",
    );
  } else {
    parts.push("Non-refundable");
  }
  if (change.allowed) {
    parts.push(
      change.penaltyAmount && change.penaltyCurrency
        ? `Changes allowed (${change.penaltyCurrency} ${change.penaltyAmount} fee)`
        : "Changes allowed",
    );
  } else {
    parts.push("No changes");
  }
  return parts.join(" · ");
}

/** Fetch change/refund conditions for a Duffel offer or order in test mode. */
export async function fetchProDuffelRulesQuote(
  input: { offerId?: string; orderId?: string },
  options?: { env?: EnvMap; fetchImpl?: typeof fetch },
): Promise<
  | { ok: true; quote: DuffelRulesQuote }
  | { ok: false; reason: "unconfigured" | "bad-request" | "not-found" | "upstream-error" }
> {
  const token = proDuffelTestToken(options?.env);
  if (!token) return { ok: false, reason: "unconfigured" };

  const offerId = input.offerId?.trim();
  const orderId = input.orderId?.trim();
  if ((!offerId && !orderId) || (offerId && orderId)) {
    return { ok: false, reason: "bad-request" };
  }
  const source: "offer" | "order" = offerId ? "offer" : "order";
  const id = (offerId || orderId)!;
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(id)) return { ok: false, reason: "bad-request" };

  const endpoint =
    source === "offer"
      ? `https://api.duffel.com/air/offers/${encodeURIComponent(id)}`
      : `https://api.duffel.com/air/orders/${encodeURIComponent(id)}`;

  const doFetch = options?.fetchImpl ?? fetch;
  try {
    const res = await doFetch(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Duffel-Version": "v2",
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, reason: res.status === 404 ? "not-found" : "upstream-error" };
    const payload = (await res.json().catch(() => null)) as {
      data?: {
        id?: string;
        total_amount?: string;
        total_currency?: string;
        conditions?: RawDuffelConditions;
      };
    } | null;
    const data = payload?.data;
    if (!data?.id) return { ok: false, reason: "not-found" };
    const changeBeforeDeparture = mapRule(data.conditions?.change_before_departure);
    const refundBeforeDeparture = mapRule(data.conditions?.refund_before_departure);
    return {
      ok: true,
      quote: {
        source,
        id: data.id,
        testMode: true,
        changeBeforeDeparture,
        refundBeforeDeparture,
        totalAmount: data.total_amount,
        totalCurrency: data.total_currency,
        summary: summarizeRules(changeBeforeDeparture, refundBeforeDeparture),
      },
    };
  } catch {
    return { ok: false, reason: "upstream-error" };
  }
}
