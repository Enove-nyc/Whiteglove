import { pbkdf2 } from "fast-sha256";

export const ACCOUNT_PASSWORD_ROUNDS = 120_000;
export const ACCOUNT_PASSWORD_BYTES = 64;

export function deriveExistingPasswordHash(password: string, salt: string): string {
  // Existing account salts are stored as strings and were hashed as UTF-8,
  // including the hex characters themselves. Keep that encoding unchanged.
  const encoder = new TextEncoder();
  return Buffer.from(pbkdf2(
    encoder.encode(password), encoder.encode(salt), ACCOUNT_PASSWORD_ROUNDS, ACCOUNT_PASSWORD_BYTES,
  )).toString("hex");
}

// This object has no public route and never persists the credential or result.
// Its CPU allowance lets us keep the existing hash on Workers Free.
export class AccountPasswordDerivation {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const input = await request.json() as { password?: unknown; salt?: unknown };
    if (typeof input.password !== "string" || typeof input.salt !== "string" || !/^[a-f0-9]{32}$/.test(input.salt)) {
      return new Response(null, { status: 400 });
    }
    return new Response(deriveExistingPasswordHash(input.password, input.salt), {
      headers: { "Cache-Control": "no-store" },
    });
  }
}
