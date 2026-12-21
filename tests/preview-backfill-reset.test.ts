import assert from "node:assert/strict";
import test from "node:test";
import { serveLightCron } from "@/lib/light-cron";

test("production rejects the preview backfill reset with 404", async () => {
  process.env.CRON_SECRET = "cron-test-secret";
  delete process.env.WGI_PREVIEW_BACKFILL_RESET;
  const headers = { authorization: "Bearer cron-test-secret" };
  for (const host of ["https://www.whitegloveitineraries.com", "https://whitegloveitineraries.com", "https://whiteglove.whitegloveitineraries.workers.dev"]) {
    const res = await serveLightCron(new Request(host + "/api/cron/flight-status?clearBackfill=1", { headers }));
    assert.equal(res.status, 404, host);
  }
});

test("a workers.dev host without the preview-only flag cannot clear the marker", async () => {
  process.env.CRON_SECRET = "cron-test-secret";
  delete process.env.WGI_PREVIEW_BACKFILL_RESET;
  const res = await serveLightCron(new Request("https://web-ttl-prod-skip-whiteglove.whitegloveitineraries.workers.dev/api/cron/flight-status?clearBackfill=1", {
    headers: { authorization: "Bearer cron-test-secret" },
  }));
  assert.equal(res.status, 404);
});

test("preview reset requires the cron secret", async () => {
  process.env.CRON_SECRET = "cron-test-secret";
  process.env.WGI_PREVIEW_BACKFILL_RESET = "1";
  const res = await serveLightCron(new Request("https://web-ttl-prod-skip-whiteglove.whitegloveitineraries.workers.dev/api/cron/flight-status?clearBackfill=1"));
  assert.equal(res.status, 401);
  delete process.env.WGI_PREVIEW_BACKFILL_RESET;
});
