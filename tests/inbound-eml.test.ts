import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { parseInboundEml } from "../lib/inbound-eml";

test("forwarded confirmation eml yields sender, recipient and text", () => {
  const raw = readFileSync(new URL("./fixtures/inbound/confirmation.eml", import.meta.url), "utf8");
  const parsed = parseInboundEml(raw);
  assert.equal(parsed.from, "dina@example.com");
  assert.deepEqual(parsed.to, ["trips+amber-cedar-river-stone@in.whitegloveitineraries.com"]);
  assert.equal(parsed.subject, "Hotel confirmation");
  assert.match(parsed.text, /Lake Como is confirmed/);
});
