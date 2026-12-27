import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pbkdf2Sync } from "node:crypto";
import { deriveAccountPassword } from "../lib/account-password";
import { passwordMatches } from "../lib/account-core";
import { AccountPasswordDerivation } from "../lib/account-password-derivation";

describe("deployed login password check", () => {
  it("derives the stored hash when WebCrypto PBKDF2 throws", async () => {
    const password = "correct horse battery";
    const salt = "0123456789abcdef0123456789abcdef";
    const stored = pbkdf2Sync(password, salt, 120_000, 64, "sha256").toString("hex");
    const subtle = crypto.subtle;
    const original = subtle.deriveBits.bind(subtle);
    subtle.deriveBits = async () => { throw new Error("Pbkdf2 failed: iteration counts above 100000 are not supported"); };
    try {
      assert.equal(await deriveAccountPassword(password, salt), stored);
      assert.equal(await passwordMatches(password, { passwordHash: stored, salt } as never), true);
      assert.equal(await passwordMatches("wrong-password", { passwordHash: stored, salt } as never), false);
    } finally {
      subtle.deriveBits = original;
    }
  });

  it("uses the password Durable Object from the Worker env when WebCrypto throws", async () => {
    const password = "correct horse battery";
    const salt = "0123456789abcdef0123456789abcdef";
    const stored = pbkdf2Sync(password, salt, 120_000, 64, "sha256").toString("hex");
    const object = new AccountPasswordDerivation();
    const binding = {
      idFromName(name: string) { return name; },
      get() {
        return { fetch(request: Request) { return object.fetch(request); } };
      },
    };
    const holder = globalThis as { __wgiWorkerEnv?: unknown };
    const previous = holder.__wgiWorkerEnv;
    holder.__wgiWorkerEnv = { ACCOUNT_PASSWORD_DERIVATION: binding };
    const subtle = crypto.subtle;
    const original = subtle.deriveBits.bind(subtle);
    subtle.deriveBits = async () => { throw new Error("Pbkdf2 failed: iteration counts above 100000 are not supported"); };
    try {
      assert.equal(await deriveAccountPassword(password, salt), stored);
      assert.equal(await passwordMatches(password, { passwordHash: stored, salt } as never), true);
    } finally {
      subtle.deriveBits = original;
      holder.__wgiWorkerEnv = previous;
    }
  });

  it("does not throw when the derived digest length differs from the stored hash", async () => {
    const salt = "0123456789abcdef0123456789abcdef";
    assert.equal(await passwordMatches("x", { passwordHash: "ab", salt } as never), false);
  });
});
