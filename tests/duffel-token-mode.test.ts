import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BOOKING_HOST } from "@/lib/private-booking";
import { duffelBearer, duffelLiveBookingAllowed, duffelModeLabel, inspectConfiguredDuffelToken } from "@/lib/duffel-token";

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
    // No request headers is not the production admin. The test token is used.
    assert.equal(duffelModeLabel(inspectConfiguredDuffelToken()), "TEST");
    assert.equal(duffelLiveBookingAllowed(new Headers({ host: "www.whitegloveitineraries.com" })), true);
    assert.equal(duffelLiveBookingAllowed(new Headers({ host: "admin.whitegloveitineraries.com" })), true);
    assert.equal(duffelModeLabel(inspectConfiguredDuffelToken(new Headers({ host: "admin.whitegloveitineraries.com" }))), "LIVE");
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

test("a host that is not book, www, or admin cannot select the live token", () => {
  const preview = "cursor-duffel-test-mode-safety-35d3-whiteglove.whitegloveitineraries.workers.dev";
  withEnv({
    DUFFEL_MODE: undefined,
    PRIVATE_BOOKING_PREVIEW_HOST: undefined,
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: undefined,
  }, () => {
    for (const host of [preview, "localhost", "evil.example", undefined]) {
      const headers = host ? new Headers({ host }) : undefined;
      const view = inspectConfiguredDuffelToken(headers);
      assert.equal(view.testOnly, true, host ?? "no headers");
      assert.equal(view.ready, false, host ?? "no headers");
      assert.equal(duffelModeLabel(view), "UNAVAILABLE", host ?? "no headers");
      const access = duffelBearer(headers);
      assert.equal(access.ok, false, host ?? "no headers");
      if (!access.ok) assert.doesNotMatch(access.detail, /duffel_live_production/);
    }
    const booked = duffelBearer(new Headers({ host: "book.whitegloveitineraries.com:443" }));
    assert.equal(booked.ok, true);
    if (booked.ok) assert.equal(booked.kind, "live");
  });

  withEnv({
    DUFFEL_MODE: "test",
    DUFFEL_ACCESS_TOKEN: "duffel_test_fallback",
    DUFFEL_TEST_ACCESS_TOKEN: "DUFFEL_LIVE_FAKE",
  }, () => {
    const view = inspectConfiguredDuffelToken(new Headers({ host: "book.whitegloveitineraries.com" }));
    assert.equal(view.blockedLive, true);
    assert.equal(duffelModeLabel(view), "BLOCKED");
  });

  withEnv({
    DUFFEL_MODE: undefined,
    DUFFEL_ACCESS_TOKEN: "duffel_live_production",
    DUFFEL_TEST_ACCESS_TOKEN: "duffel_live_abc!",
  }, () => {
    const view = inspectConfiguredDuffelToken(new Headers({ host: preview }));
    assert.equal(view.blockedLive, true);
    assert.equal(duffelModeLabel(view), "BLOCKED");
    assert.equal(duffelBearer(new Headers({ host: preview })).ok, false);
  });
});

test("the indicator is on the unlocked booking pages and the admin Duffel screens", () => {
  const booking = "app/private-booking/(booking)/layout.tsx";
  for (const file of [booking, "app/admin/duffel/layout.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /DuffelModeBanner/, file);
    assert.match(source, /inspectConfiguredDuffelToken\(await headers\(\)\)/, file);
  }
  assert.doesNotMatch(readFileSync("app/private-booking/layout.tsx", "utf8"), /DuffelModeBanner/);
  assert.match(readFileSync("app/api/flights/book/route.ts", "utf8"), /duffelLiveBookingAllowed\(request\.headers\)/);
  assert.match(readFileSync("app/api/admin/duffel-test/route.ts", "utf8"), /duffelBearer\(request\.headers\)/);
  assert.doesNotMatch(readFileSync("app/api/admin/duffel-test/route.ts", "utf8"), /readApiKey\(/);
  assert.match(readFileSync("lib/travel/adapters/duffel-flights.ts", "utf8"), /duffelBearer\(await selectionHeaders\(\)\)/);
  assert.match(readFileSync("app/admin/duffel/layout.tsx", "utf8"), /area="money"/);
  const banner = readFileSync("components/DuffelModeBanner.tsx", "utf8");
  assert.doesNotMatch(banner, /process\.env/);
  assert.doesNotMatch(banner, /duffel_(live|test)_/);
  assert.doesNotMatch(readFileSync("app/book/page.tsx", "utf8"), /DuffelModeBanner|duffelBearer/);
  assert.doesNotMatch(readFileSync("lib/booking-partners.ts", "utf8"), /DUFFEL_MODE|DUFFEL_TEST_ACCESS_TOKEN/);
});

/** A read of the live token, including the forms a Worker binding uses. */
function readsLiveDuffelToken(code: string): boolean {
  const patterns = [
    /process\.env\.DUFFEL_ACCESS_TOKEN\b/,
    /process\.env\[\s*["']DUFFEL_ACCESS_TOKEN["']\s*\]/,
    /\{\s*[\s\S]*?\bDUFFEL_ACCESS_TOKEN\b[\s\S]*?\}\s*=\s*process\.env\b/,
    /(?<![.\w])env\.DUFFEL_ACCESS_TOKEN\b/,
    /\.env\.DUFFEL_ACCESS_TOKEN\b/,
    /(?<![.\w])env\[\s*["']DUFFEL_ACCESS_TOKEN["']\s*\]/,
    /readApiKey\(\s*["']DUFFEL_ACCESS_TOKEN["']\s*\)/,
  ];
  return patterns.some((pattern) => pattern.test(code));
}

test("nothing outside the token module reads the live Duffel token", async () => {
  assert.equal(readsLiveDuffelToken("process.env.DUFFEL_ACCESS_TOKEN"), true);
  assert.equal(readsLiveDuffelToken("process.env[\"DUFFEL_ACCESS_TOKEN\"]"), true);
  assert.equal(readsLiveDuffelToken("process.env['DUFFEL_ACCESS_TOKEN']"), true);
  assert.equal(readsLiveDuffelToken("const { DUFFEL_ACCESS_TOKEN } = process.env"), true);
  assert.equal(readsLiveDuffelToken("const { DUFFEL_ACCESS_TOKEN: token } = process.env"), true);
  assert.equal(readsLiveDuffelToken("env.DUFFEL_ACCESS_TOKEN"), true);
  assert.equal(readsLiveDuffelToken("c.env.DUFFEL_ACCESS_TOKEN"), true);
  assert.equal(readsLiveDuffelToken("env[\"DUFFEL_ACCESS_TOKEN\"]"), true);
  assert.equal(readsLiveDuffelToken("Check DUFFEL_ACCESS_TOKEN in the dashboard"), false);

  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const found: string[] = [];
  const scan = (path: string) => {
    const code = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    if (path === "app/admin/settings/connections/page.tsx") {
      const withoutPresence = code.replace(/DUFFEL_ACCESS_TOKEN:\s*process\.env\.DUFFEL_ACCESS_TOKEN\s*,?/, "");
      if (readsLiveDuffelToken(withoutPresence)) found.push(path);
      return;
    }
    if (readsLiveDuffelToken(code)) found.push(path);
  };
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === ".next") continue;
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      if (/\.(ts|tsx|mjs|js)$/.test(path)) scan(path);
    }
  };
  for (const dir of ["app", "lib", "components", "scripts"]) walk(dir);
  for (const entry of readdirSync(".")) {
    if (!/\.(ts|tsx|mjs|js)$/.test(entry) || statSync(entry).isDirectory()) continue;
    scan(entry);
  }
  // lib/duffel-token.ts is the one module allowed to read the value.
  assert.deepEqual(found.filter((path) => path !== "lib/duffel-token.ts"), []);
  const connections = readFileSync("app/admin/settings/connections/page.tsx", "utf8");
  assert.equal(connections.match(/process\.env\.DUFFEL_ACCESS_TOKEN/g)?.length, 1);
  assert.match(connections, /DUFFEL_ACCESS_TOKEN: process\.env\.DUFFEL_ACCESS_TOKEN/);
  assert.ok(readdirSync(".").includes("middleware.ts"));
  assert.ok(readdirSync(".").includes("cloudflare-worker.ts"));
});
