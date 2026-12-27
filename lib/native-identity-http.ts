/** Small shared pieces for the identity routes (native and web). */
import { withCookies } from "@/lib/front-cookie";
import { rateLimit, tooManyMessage } from "@/lib/rate-limit";
import { IdentityStoreError, travelerCodesEnabled, type Outcome } from "@/lib/traveler-identity";
import type { NativeIdentityError } from "@/types/native-identity";

export const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };

export function identityJson<T>(body: T, status = 200, headers: Record<string, string> = {}) {
  return withCookies(Response.json(body, { status, headers: { ...NO_STORE, ...headers } }));
}
export function identityError(status: number, error: NativeIdentityError["error"], message: string, extra: Partial<NativeIdentityError> = {}) {
  const headers: Record<string, string> = {};
  if (extra.retryAfter) headers["Retry-After"] = String(extra.retryAfter);
  if (status === 401) headers["WWW-Authenticate"] = `Bearer realm="trip"${error === "token-expired" ? ', error="invalid_token"' : ""}`;
  return identityJson({ error, message, ...extra } satisfies NativeIdentityError, status, headers);
}
export function fromOutcome<T>(outcome: Outcome<T>, ok: (value: T) => Response) {
  if (outcome.ok) return ok(outcome.value);
  return identityError(outcome.status, outcome.error, outcome.message, outcome.trips ? { trips: outcome.trips } : {});
}
/** Off unless WGI_TRAVELER_CODES=1: the routes answer 404 exactly as if they did not exist. */
export function disabledResponse() {
  return travelerCodesEnabled() ? null : identityError(404, "disabled", "Not available.");
}
/** JSON body of at most `max` bytes, or null. */
export async function readBody<T>(request: Request, max = 4096): Promise<T | null> {
  const text = await request.text().catch(() => "");
  if (!text || text.length > max) return null;
  try { const value = JSON.parse(text) as unknown; return value && typeof value === "object" && !Array.isArray(value) ? value as T : null; } catch { return null; }
}
/** Every key must pass; the first that fails answers 429. */
export async function gate(limits: { key: string; limit: number; windowSeconds: number }[]) {
  for (const { key, limit, windowSeconds } of limits) {
    const result = await rateLimit(key, { limit, windowSeconds });
    if (!result.ok) return identityError(429, "rate-limited", tooManyMessage(result.retryAfter), { retryAfter: result.retryAfter });
  }
  return null;
}
/** Storage trouble is a 503, never a 500 with a stack. */
export async function guarded<T extends Response>(run: () => Promise<T>): Promise<T | ReturnType<typeof identityJson>> {
  try { return await run(); } catch (error) {
    if (!(error instanceof IdentityStoreError)) console.error("[identity]", error);
    return identityError(503, "unavailable", "Please try again in a moment.");
  }
}
