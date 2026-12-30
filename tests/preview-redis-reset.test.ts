import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseStartRedisMarkdown, refuseForeignWrite, refuseProductionTarget } from "../scripts/preview-redis-parse.mjs";

const SAMPLE = `
# Temporary Redis
**Endpoint:** example-preview.upstash.io
**Token:** AX_secret_token_value
**ID:** 11111111-2222-3333-4444-555555555555
**Expiry:** 2026-12-31
https://console.upstash.com/redis/11111111-2222-3333-4444-555555555555
`;

describe("preview Redis reset", () => {
  it("parses Endpoint, Token, id and expiry from the start-redis markdown", () => {
    const parsed = parseStartRedisMarkdown(SAMPLE);
    assert.equal(parsed.url, "https://example-preview.upstash.io");
    assert.equal(parsed.token, "AX_secret_token_value");
    assert.equal(parsed.id, "11111111-2222-3333-4444-555555555555");
    assert.equal(parsed.expiry, "2026-12-31");
    assert.match(parsed.consoleUrl, /console\.upstash\.com/);
  });

  it("refuses a production Redis host and any env that names production", () => {
    assert.throws(() => refuseProductionTarget({
      url: "https://prod-db.upstash.io",
      denyHosts: ["prod-db.upstash.io"],
    }), /production Redis host/);
    assert.throws(() => refuseProductionTarget({
      url: "https://example-preview.upstash.io",
      env: { WRANGLER_ENV: "production" },
    }), /names production/);
    assert.equal(refuseProductionTarget({ url: "https://example-preview.upstash.io", env: { WGI_PREVIEW: "1" } }), "example-preview.upstash.io");
  });

  it("refuses a write that is not to the newly created database", () => {
    refuseForeignWrite("https://new.upstash.io", "https://new.upstash.io");
    assert.throws(() => refuseForeignWrite("https://other.upstash.io", "https://new.upstash.io"), /newly created/);
  });
});
