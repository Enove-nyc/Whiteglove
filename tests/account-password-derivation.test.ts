import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import { test } from "node:test";
import { AccountPasswordDerivation, deriveExistingPasswordHash } from "../lib/account-password-derivation";

test("Cloudflare generates the exact existing account hash, including Unicode passwords", async () => {
  const password = "Trip password Café! ✈";
  const salt = "0123456789abcdef0123456789abcdef";
  const existingHash = pbkdf2Sync(password, salt, 120_000, 64, "sha256").toString("hex");
  assert.equal(deriveExistingPasswordHash(password, salt), existingHash);
  const response = await new AccountPasswordDerivation().fetch(new Request("https://internal.test", {
    method: "POST",
    body: JSON.stringify({ password, salt }),
  }));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), existingHash);
});
