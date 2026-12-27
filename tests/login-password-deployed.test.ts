import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pbkdf2Sync } from "node:crypto";
import { deriveAccountPassword } from "../lib/account-password";
import { passwordMatches } from "../lib/account-core";

describe("deployed login password check", () => {
  it("falls back to Node PBKDF2 when WebCrypto derivation throws", async () => {
    const password = "correct horse battery";
    const salt = "0123456789abcdef0123456789abcdef";
    const stored = pbkdf2Sync(password, salt, 120_000, 64, "sha256").toString("hex");
    const subtle = crypto.subtle;
    const original = subtle.deriveBits.bind(subtle);
    subtle.deriveBits = async () => { throw new Error("PBKDF2 unavailable"); };
    try {
      assert.equal(await deriveAccountPassword(password, salt), stored);
      assert.equal(await passwordMatches(password, { passwordHash: stored, salt } as never), true);
      assert.equal(await passwordMatches("wrong-password", { passwordHash: stored, salt } as never), false);
    } finally {
      subtle.deriveBits = original;
    }
  });

  it("does not throw when the derived digest length differs from the stored hash", async () => {
    const salt = "0123456789abcdef0123456789abcdef";
    assert.equal(await passwordMatches("x", { passwordHash: "ab", salt } as never), false);
  });
});
