import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { resetGoogleJwksCache, verifyGoogleIdToken } from "@/lib/google-jwks";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" });
const KID = "test-kid";

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function token(claims: Record<string, unknown>, kid = KID): string {
  const header = b64url(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }));
  const payload = b64url(JSON.stringify(claims));
  const signature = sign("RSA-SHA256", Buffer.from(header + "." + payload), privateKey).toString("base64url");
  return header + "." + payload + "." + signature;
}

const AUD = "web-client.apps.googleusercontent.com";

describe("Google ID token verification", () => {
  beforeEach(() => {
    resetGoogleJwksCache();
    globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: "RS256", use: "sig" }] }), {
      status: 200,
      headers: { "cache-control": "public, max-age=3600" },
    })) as typeof fetch;
  });

  it("accepts a token signed by the test key", async () => {
    const now = Math.floor(Date.now() / 1000);
    const result = await verifyGoogleIdToken(token({
      iss: "https://accounts.google.com",
      aud: AUD,
      exp: now + 600,
      email: "traveler@example.com",
      email_verified: true,
      sub: "google-sub",
    }), [AUD]);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.claims.sub, "google-sub");
  });

  it("rejects a token for another audience", async () => {
    const now = Math.floor(Date.now() / 1000);
    const result = await verifyGoogleIdToken(token({
      iss: "https://accounts.google.com",
      aud: "other-client",
      exp: now + 600,
      sub: "google-sub",
    }), [AUD]);
    assert.deepEqual(result, { ok: false, reason: "audience" });
  });

  it("rejects an expired token beyond the skew", async () => {
    const now = Math.floor(Date.now() / 1000);
    const result = await verifyGoogleIdToken(token({
      iss: "https://accounts.google.com",
      aud: AUD,
      exp: now - 120,
      sub: "google-sub",
    }), [AUD]);
    assert.deepEqual(result, { ok: false, reason: "expired" });
  });

  it("rejects a bad signature", async () => {
    const now = Math.floor(Date.now() / 1000);
    const good = token({ iss: "https://accounts.google.com", aud: AUD, exp: now + 600, sub: "google-sub" });
    const parts = good.split(".");
    parts[2] = b64url("not-a-signature");
    const result = await verifyGoogleIdToken(parts.join("."), [AUD]);
    assert.equal(result.ok, false);
  });
});
