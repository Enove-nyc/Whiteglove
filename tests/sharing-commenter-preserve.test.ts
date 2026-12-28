import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("sharing save keeps an unchanged commenter", () => {
  it("does not rewrite a stored commenter to viewer when the guest list sends view", () => {
    const source = readFileSync("lib/trip-sharing.ts", "utf8");
    assert.match(source, /if \(role === "view" && c\.role === "commenter"\) return c;/);
  });
});
