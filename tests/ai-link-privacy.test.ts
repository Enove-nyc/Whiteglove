import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aiTripText, redactForAi } from "../lib/ai-link-store";

describe("AI assistant link privacy", () => {
  it("removes emails, phones and private documents", () => {
    const clean = redactForAi({
      title: "Lake Como",
      travelers: [{ name: "Adult", email: "guest@example.com", phone: "555" }],
      notes: "Write to host@example.com",
      attachments: [{ name: "passport.pdf" }],
      documents: ["secret"],
    });
    const text = JSON.stringify(clean) + aiTripText(clean);
    assert.equal(text.includes("@"), false);
    assert.equal(text.includes("passport.pdf"), false);
    assert.equal(text.includes("Lake Como"), true);
  });
});
