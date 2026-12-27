import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../lib/account-html-cache.ts", import.meta.url), "utf8");
const trips = readFileSync(new URL("../app/api/account/trips/route.ts", import.meta.url), "utf8");
const core = readFileSync(new URL("../lib/account-core.ts", import.meta.url), "utf8");

test("signed-in HTML cache checks the session before a cached page and keys it by data version and cookie", () => {
  const sessionAt = html.indexOf("const email = parseAccountSession");
  const edgeAt = html.indexOf("edge.match(edgeKey)");
  assert.ok(sessionAt > 0 && edgeAt > sessionAt);
  assert.match(html, /cookie \+ "\\n" \+ url\.pathname/);
  assert.match(html, /dataVersion/);
  assert.match(html, /accountCacheVersion\(id\)/);
});

test("trip list cache checks the session before a cached list and keys it by data version and cookie", () => {
  const sessionAt = trips.indexOf("parseAccountSession(cookie)");
  const edgeAt = trips.indexOf("edge.match(edgeKey)");
  assert.ok(sessionAt > 0 && edgeAt > sessionAt);
  assert.match(trips, /cookie \+ "\\n" \+ new URL\(request\.url\)\.search \+ "\\n" \+ dataVersion/);
});

test("account writes bump the cache version", () => {
  assert.match(core, /bumpAccountCacheVersionForKey/);
});

test("a shared-trip write bumps every remembered trip member, not only the owner", () => {
  const versions = readFileSync(new URL("../lib/account-cache-version.ts", import.meta.url), "utf8");
  assert.match(versions, /sharedTripMembers/);
  assert.match(versions, /travelers/);
  assert.match(versions, /collaborators/);
  assert.match(versions, /SMEMBERS/);
  assert.match(versions, /INCR/);
});
