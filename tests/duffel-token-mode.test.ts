import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BOOKING_HOST } from "@/lib/private-booking";
import { duffelBearer, duffelModeLabel, inspectConfiguredDuffelToken } from "@/lib/duffel-token";

const PREVIEW = "preview-whiteglove.example.workers.dev";

function withEnv(values: Record<string, string | undefined>, run: () => void) {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("the mode label follows the selected token and never a separate guess", () => {
  assert.equal(duffelModeLabel({ kind: "live", blockedLive: false }), "LIVE");
  assert.equal(duffelModeLabel({ kind: "test", blockedLive: false }), "TEST");
  assert.equal(duffelModeLabel({ kind: "missing", blockedLive: false }), "UNAVAILABLE");
  assert.equal(duffelModeLabel({ kind: "live", blockedLive: true }), "BLOCKED");
});

test("test mode cannot select the live token", () => {
  const preview = new Headers({ host: PREVIEW });
  const production = new Headers({ host: BOOKING_HOST });
  withEnv({
    PRIVATE_BOOKING_PREVIEW_HOST: PREVIEW,
    DUFFEL_MODE: undefined,
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: "duffel_test_sample",
  }, () => {
    assert.deepEqual(duffelBearer(production), { ok: true, token: "duffel_live_production", kind: "live" });
    assert.equal(duffelModeLabel(inspectConfiguredDuffelToken(production)), "LIVE");
    assert.deepEqual(duffelBearer(preview), { ok: true, token: "duffel_test_sample", kind: "test" });
    assert.equal(duffelModeLabel(inspectConfiguredDuffelToken(preview)), "TEST");
    assert.equal(inspectConfiguredDuffelToken().kind, "live");
  });

  withEnv({
    DUFFEL_MODE: "test",
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: "duffel_test_sample",
    PRIVATE_BOOKING_PREVIEW_HOST: undefined,
  }, () => {
    assert.deepEqual(duffelBearer(production), { ok: true, token: "duffel_test_sample", kind: "test" });
    assert.deepEqual(duffelBearer(), { ok: true, token: "duffel_test_sample", kind: "test" });
    assert.equal(duffelModeLabel(inspectConfiguredDuffelToken()), "TEST");
  });

  withEnv({
    DUFFEL_MODE: "TEST",
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: "duffel_test_sample",
  }, () => {
    const access = duffelBearer(production);
    assert.equal(access.ok, true);
    if (access.ok) assert.equal(access.kind, "test");
  });

  withEnv({
    DUFFEL_MODE: "true",
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: "duffel_test_sample",
  }, () => {
    assert.equal(duffelModeLabel(inspectConfiguredDuffelToken(production)), "LIVE");
  });

  withEnv({
    DUFFEL_MODE: "test",
    DUFFEL_ACCESS_TOKEN: "duffel_test_fallback",
    DUFFEL_TEST_ACCESS_TOKEN: "duffel_live_misplaced",
  }, () => {
    const view = inspectConfiguredDuffelToken(production);
    assert.equal(view.ready, false);
    assert.equal(view.blockedLive, true);
    assert.equal(view.testOnly, true);
    assert.equal(duffelModeLabel(view), "BLOCKED");
    const access = duffelBearer(production);
    assert.equal(access.ok, false);
    if (!access.ok) {
      assert.doesNotMatch(`${access.message} ${access.detail}`, /duffel_live_misplaced/);
      assert.doesNotMatch(`${access.message} ${access.detail}`, /duffel_test_fallback/);
      assert.match(access.detail, /will not be used/);
    }
  });

  withEnv({
    DUFFEL_MODE: "test",
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: undefined,
  }, () => {
    const view = inspectConfiguredDuffelToken();
    assert.equal(view.ready, false);
    assert.equal(view.blockedLive, false);
    assert.equal(view.testOnly, true);
    assert.equal(duffelModeLabel(view), "UNAVAILABLE");
    const access = duffelBearer();
    assert.equal(access.ok, false);
    if (!access.ok) assert.match(access.detail, /live token is not used/);
  });

  withEnv({
    PRIVATE_BOOKING_PREVIEW_HOST: PREVIEW,
    DUFFEL_MODE: "live",
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: "duffel_test_sample",
  }, () => {
    assert.deepEqual(duffelBearer(preview), { ok: true, token: "duffel_test_sample", kind: "test" });
    assert.equal(duffelModeLabel(inspectConfiguredDuffelToken(production)), "LIVE");
  });
});

test("the indicator is on the private booking pages and the admin Duffel screens", () => {
  for (const file of ["app/private-booking/layout.tsx", "app/admin/duffel/layout.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /DuffelModeBanner/, file);
    assert.match(source, /inspectConfiguredDuffelToken\(await headers\(\)\)/, file);
  }
  assert.match(readFileSync("app/admin/duffel/layout.tsx", "utf8"), /area="money"/);
  const banner = readFileSync("components/DuffelModeBanner.tsx", "utf8");
  assert.doesNotMatch(banner, /process\.env/);
  assert.doesNotMatch(banner, /duffel_(live|test)_/);
  assert.doesNotMatch(readFileSync("app/book/page.tsx", "utf8"), /DuffelModeBanner|duffelBearer/);
  assert.doesNotMatch(readFileSync("lib/booking-partners.ts", "utf8"), /DUFFEL_MODE|DUFFEL_TEST_ACCESS_TOKEN/);
});
