import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { base32Decode, base32Encode, newTotpSecret, otpauthUri, sealSecret, openSecret, totpAt, totpMatches } from "../lib/totp";
import { redactForAi } from "../lib/ai-link-store";

describe("TOTP", () => {
  it("round-trips base32 and accepts the current code", () => {
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret";
    const secret = newTotpSecret();
    assert.equal(base32Encode(base32Decode(secret)), secret);
    const code = totpAt(secret);
    assert.equal(totpMatches(secret, code), true);
    assert.equal(totpMatches(secret, "000000") && code !== "000000", false);
    assert.match(otpauthUri(secret, "owner@example.com"), /^otpauth:\/\/totp\//);
    const sealed = sealSecret(secret);
    assert.notEqual(sealed, secret);
    assert.equal(openSecret(sealed), secret);
  });
});

describe("AI link privacy", () => {
  it("drops emails from a trip payload", () => {
    const clean = JSON.stringify(redactForAi({ title: "Lake Como", travelers: [{ name: "A", email: "a@example.com" }] }));
    assert.equal(clean.includes("@"), false);
  });
});
