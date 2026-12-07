/**
 * Whether the Duffel access token is a real one, without ever printing it.
 *
 * A common local setup pastes the variable name as the value
 * (`DUFFEL_ACCESS_TOKEN="DUFFEL_ACCESS_TOKEN"`). That is not a token: Duffel
 * will 401, and treating it as "connected" made the admin search look ready
 * when it could not run. Real tokens start `duffel_test_` or `duffel_live_`.
 */

import { isBookingPreview } from "@/lib/private-booking";
import { cleanKey } from "@/lib/api-key";
import { DUFFEL_DASHBOARD } from "@/lib/duffel-api";

export { DUFFEL_DASHBOARD };

export type DuffelTokenKind = "missing" | "placeholder" | "unrecognised" | "test" | "live";

const PLACEHOLDERS = new Set([
  "DUFFEL_ACCESS_TOKEN",
  "DUFFEL_API_KEY",
  "your_duffel_access_token",
  "changeme",
  "placeholder",
  "xxx",
  "replace-me",
]);

function looksLikePlaceholder(value: string): boolean {
  if (PLACEHOLDERS.has(value) || PLACEHOLDERS.has(value.toLowerCase())) return true;
  // Angle-bracket or dollar-style env templates, not a token.
  return /^<.+>$/.test(value) || /^\$\{?.+\}$/.test(value);
}

/** Named access so Next keeps the server env substitution. */
export function duffelEnvToken(): string | undefined {
  return process.env.DUFFEL_ACCESS_TOKEN;
}

/** Named access so Next keeps the server env substitution. */
function duffelTestEnvToken(): string | undefined {
  return process.env.DUFFEL_TEST_ACCESS_TOKEN;
}

/**
 * `test` forces every Duffel call onto the test token. Any other value,
 * including empty, leaves the booking host and the admin on DUFFEL_ACCESS_TOKEN.
 * A preview host stays test-only either way.
 */
export function duffelTestModeRequested(): boolean {
  return (process.env.DUFFEL_MODE ?? "").trim().toLowerCase() === "test";
}

export function inspectDuffelToken(raw?: string): { kind: DuffelTokenKind; ready: boolean } {
  const value = (raw ?? "").trim();
  if (!value) return { kind: "missing", ready: false };
  if (looksLikePlaceholder(value)) return { kind: "placeholder", ready: false };
  if (/^duffel_test_[0-9A-Za-z_-]+$/.test(value)) return { kind: "test", ready: true };
  if (/^duffel_live_[0-9A-Za-z_-]+$/.test(value)) return { kind: "live", ready: true };
  return { kind: "unrecognised", ready: false };
}

type HeadersLike = { get(name: string): string | null };

export type DuffelTokenView = {
  kind: DuffelTokenKind;
  ready: boolean;
  /** Preview host or DUFFEL_MODE=test. A live token is never selected. */
  testOnly: boolean;
  /** The test variable itself holds a live token, so no call is made. */
  blockedLive: boolean;
};

export type DuffelModeLabel = "LIVE" | "TEST" | "BLOCKED" | "UNAVAILABLE";

/** The word on the booking and admin screens. It follows the token that was selected. */
export function duffelModeLabel(view: Pick<DuffelTokenView, "kind" | "blockedLive">): DuffelModeLabel {
  if (view.blockedLive) return "BLOCKED";
  if (view.kind === "live") return "LIVE";
  if (view.kind === "test") return "TEST";
  return "UNAVAILABLE";
}

function configuredAccessToken(): string | undefined {
  return cleanKey(duffelEnvToken()) ?? duffelEnvToken();
}

function cleanedTestToken(): string | undefined {
  return cleanKey(duffelTestEnvToken()) ?? undefined;
}

function liveTokenInTestSlot(): boolean {
  return inspectDuffelToken(cleanedTestToken()).kind === "live";
}

function testTokenOnly(allowAccessTokenIfTest: boolean): string | undefined {
  const testToken = cleanedTestToken();
  if (testToken) return inspectDuffelToken(testToken).kind === "test" ? testToken : undefined;
  if (!allowAccessTokenIfTest) return undefined;
  const accessToken = configuredAccessToken();
  return inspectDuffelToken(accessToken).kind === "test" ? accessToken : undefined;
}

function duffelTokenFor(headers?: HeadersLike): string | undefined {
  if (duffelTestModeRequested()) return testTokenOnly(false);
  if (headers && isBookingPreview(headers)) return testTokenOnly(true);
  return configuredAccessToken();
}

export function inspectConfiguredDuffelToken(headers?: HeadersLike): DuffelTokenView {
  const testOnly = duffelTestModeRequested() || Boolean(headers && isBookingPreview(headers));
  const inspected = inspectDuffelToken(duffelTokenFor(headers));
  return {
    kind: inspected.kind,
    ready: inspected.ready,
    testOnly,
    blockedLive: testOnly && !inspected.ready && liveTokenInTestSlot(),
  };
}

export function duffelTokenHelp(kind: DuffelTokenKind): { message: string; detail: string } {
  if (kind === "missing") {
    return {
      message: "The Duffel account is not connected.",
      detail: `Add a real DUFFEL_ACCESS_TOKEN from the Duffel dashboard (${DUFFEL_DASHBOARD}) under Developers, set it in Cloudflare Workers, then redeploy. A made-up value will not work.`,
    };
  }
  if (kind === "placeholder") {
    return {
      message: "DUFFEL_ACCESS_TOKEN is still a placeholder, not a token from Duffel.",
      detail: `Create an access token in the Duffel dashboard (${DUFFEL_DASHBOARD} → Developers) and paste that value into Cloudflare Workers as DUFFEL_ACCESS_TOKEN, then redeploy. Do not invent a token.`,
    };
  }
  if (kind === "unrecognised") {
    return {
      message: "DUFFEL_ACCESS_TOKEN is not a Duffel access token.",
      detail: `A real token starts with duffel_test_ (sandbox fares) or duffel_live_ (real fares). Copy it from ${DUFFEL_DASHBOARD} → Developers, then redeploy.`,
    };
  }
  return {
    message: "The Duffel account is connected.",
    detail:
      kind === "test"
        ? "This is a test token: Duffel returns invented flights that cannot be ticketed. Swap it for a live token when you are ready to issue a real ticket."
        : "This is a live token. A search here creates real offers; booking uses the customer card through Duffel with the travel supplier as merchant of record.",
  };
}

/**
 * The bearer token for admin Duffel calls, or a message that is safe to show.
 * Never includes the secret.
 */
export function duffelBearer(headers?: HeadersLike):
  | { ok: true; token: string; kind: "test" | "live" }
  | { ok: false; message: string; detail: string } {
  const view = inspectConfiguredDuffelToken(headers);
  const raw = duffelTokenFor(headers);
  const cleaned = cleanKey(raw);
  if (!view.ready || (view.kind !== "test" && view.kind !== "live") || !cleaned) {
    if (view.blockedLive) {
      return {
        ok: false,
        message: "Duffel test mode is blocked.",
        detail: "DUFFEL_TEST_ACCESS_TOKEN is a live token. It will not be used. Replace it with a token that starts with duffel_test_.",
      };
    }
    if (view.testOnly) {
      return {
        ok: false,
        message: "Duffel test mode needs a test token.",
        detail: "Set DUFFEL_TEST_ACCESS_TOKEN to a token that starts with duffel_test_. The live token is not used.",
      };
    }
    const help = duffelTokenHelp(view.kind);
    return { ok: false, message: help.message, detail: help.detail };
  }
  return { ok: true, token: cleaned, kind: view.kind };
}
