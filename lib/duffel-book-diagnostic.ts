/**
 * Why a test booking did not come back confirmed. Codes only: no Duffel
 * message text, no token, no traveler details. Live responses do not use this.
 */

export type TestBookingCause = "duplicate-claim" | "duffel-error" | "network" | "missing-reference" | "awaiting-payment" | "offer_expired";

export type TestBookingDiagnostic = {
  cause: TestBookingCause;
  duffelStatus?: number;
  duffelError?: { code?: string; type?: string };
};

type DuffelErrorBody = { errors?: Array<{ code?: unknown; type?: unknown }> };

export function classifyDuffelOrderFailure(
  status: number | undefined,
  data: { id?: string; booking_reference?: string; payment_status?: { awaiting_payment?: boolean } } | undefined,
  network: boolean,
): TestBookingCause {
  if (network) return "network";
  if (data?.payment_status?.awaiting_payment === true) return "awaiting-payment";
  if (typeof status === "number" && status >= 400) return "duffel-error";
  if (!data?.id || !data?.booking_reference) return "missing-reference";
  return "missing-reference";
}

export function testBookingDiagnostic(
  cause: TestBookingCause,
  status?: number,
  body?: DuffelErrorBody | null,
): TestBookingDiagnostic {
  const diagnostic: TestBookingDiagnostic = { cause };
  if (typeof status === "number") diagnostic.duffelStatus = status;
  const first = body?.errors?.[0];
  const code = typeof first?.code === "string" ? first.code : undefined;
  const type = typeof first?.type === "string" ? first.type : undefined;
  if (code || type) diagnostic.duffelError = { ...(code ? { code } : {}), ...(type ? { type } : {}) };
  return diagnostic;
}

/** Empty for a live booking, so the JSON stays the live shape. */
export function testDiagnosticFields(kind: "test" | "live", diagnostic: TestBookingDiagnostic): { diagnostic?: TestBookingDiagnostic } {
  if (kind !== "test") return {};
  console.error("[duffel-test-booking] " + JSON.stringify(diagnostic));
  return { diagnostic };
}
