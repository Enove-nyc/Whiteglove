/**
 * The sign-in, session-check, logout, code-claim and trip-identity routes must
 * not load kosher-zmanim, the itinerary model or the full account store when
 * they start: on Workers Free that load alone cost 40-60 ms of CPU. This walks
 * the static import graph (dynamic import() is lazy and allowed) from each
 * route and fails if any of them reach the heavy modules again.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^;'"]*?)\s+from\s+["']([^"']+)["']|(?:^|\n)\s*import\s+["']([^"']+)["']/g;

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? path.normalize(path.join(path.dirname(from), spec)) : null;
  if (base === null) return "npm:" + spec;
  for (const candidate of [base, base + ".ts", base + ".tsx", base + "/index.ts", base + "/index.tsx"]) {
    if (existsSync(candidate) && !candidate.endsWith("/") && candidate.match(/\.[a-z]+$/)) return candidate;
  }
  return null;
}

/** Files and packages a module loads eagerly (type-only imports and import() excluded), with the path to each. */
function eagerGraph(entry: string): Map<string, string | null> {
  const seen = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    if (file.startsWith("npm:")) continue;
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(IMPORT)) {
      if (m[1]) continue;
      const names = m[2] ?? "";
      const braces = names.match(/\{([^}]*)\}/);
      const outside = names.replace(/\{[^}]*\}/, "").replace(/,/g, "").trim();
      if (braces && !outside && braces[1].split(",").every((n) => !n.trim() || n.trim().startsWith("type "))) continue;
      const target = resolve(file, m[3] ?? m[4]);
      if (target && !seen.has(target)) { seen.set(target, file); queue.push(target); }
    }
  }
  return seen;
}

function chain(graph: Map<string, string | null>, target: string): string {
  const out = [target];
  for (let at = graph.get(target); at; at = graph.get(at)) out.push(at);
  return out.reverse().join(" -> ");
}

const routeFiles = (dir: string) => readdirSync(dir).map((d) => path.join(dir, d, "route.ts")).filter((f) => existsSync(f));
const ROUTES = [
  "app/api/account/login/route.ts", "app/api/account/logout/route.ts", "app/api/account/me/route.ts",
  ...routeFiles("app/api/trip-identity"), ...routeFiles("app/api/native/v1/identity"),
];
const HEAVY = ["npm:kosher-zmanim", "npm:luxon", "lib/zmanim.ts", "data/itinerary.ts", "lib/account-store.ts", "lib/push-notify.ts", "lib/flight-status.ts", "npm:web-push", "npm:tz-lookup"];

describe("thin auth import graph", () => {
  it("covers every sign-in, session, logout, claim and identity route", () => {
    assert.ok(ROUTES.length >= 15, String(ROUTES.length));
    for (const r of ["app/api/trip-identity/claim/route.ts", "app/api/trip-identity/who/route.ts", "app/api/native/v1/identity/redeem/route.ts"]) assert.ok(ROUTES.includes(r), r);
  });

  for (const route of ROUTES) {
    it(`${route} loads none of the heavy modules`, () => {
      const graph = eagerGraph(route);
      for (const heavy of HEAVY) assert.ok(!graph.has(heavy), `${heavy} is back: ${chain(graph, heavy)}`);
    });
  }

  it("lib/account-core imports only the small pieces it needs", () => {
    const graph = eagerGraph("lib/account-core.ts");
    const files = [...graph.keys()].filter((f) => f !== "lib/account-core.ts").sort();
    assert.deepEqual(files, [
      "data/itinerary-empty.ts", "lib/account-password-derivation.ts", "lib/account-password.ts", "lib/account-session-revocation.ts", "lib/account-session.ts", "lib/identity.ts",
      "npm:@opennextjs/cloudflare", "npm:crypto", "npm:fast-sha256", "npm:node:crypto",
    ]);
  });

  it("password hashing stays in its Durable Object: the core only calls deriveAccountPassword", () => {
    const src = readFileSync("lib/account-core.ts", "utf8");
    assert.doesNotMatch(src, /pbkdf2/i);
    assert.match(src, /await deriveAccountPassword\(password, record\.salt\)/);
    assert.match(readFileSync("lib/account-password.ts", "utf8"), /ACCOUNT_PASSWORD_DERIVATION/);
  });

  it("the old path re-exports the core's functions instead of keeping copies", () => {
    const store = readFileSync("lib/account-store.ts", "utf8");
    const core = readFileSync("lib/account-core.ts", "utf8");
    const exported = [...core.matchAll(/^export (?:async )?function (\w+)/gm)].map((m) => m[1]);
    assert.ok(exported.length >= 15);
    const reexports = [...store.matchAll(/export \{([^}]*)\} from "@\/lib\/account-core";/g)];
    assert.ok(reexports.length, "lib/account-store must re-export lib/account-core");
    const names = reexports.flatMap((m) => m[1].split(",")).map((n) => n.trim());
    for (const name of exported) {
      if (["redis", "readJson", "writeJson", "deleteKey", "redisConfig", "accountKey", "dataKey", "normalizeId", "passwordMatches", "tripId", "accountWithTrips", "travelerShareKey", "shareKey", "shareToken"].includes(name)) continue;
      assert.ok(names.includes(name), `${name} is not re-exported`);
      assert.doesNotMatch(store, new RegExp(`^export (async )?function ${name}\\b`, "m"), `${name} is defined twice`);
    }
  });

  it("only the trip-identity password path loads the full store, lazily", () => {
    const identity = readFileSync("lib/traveler-identity.ts", "utf8");
    assert.doesNotMatch(identity, /^import \{[^}]*\} from "@\/lib\/account-store"/m);
    assert.equal((identity.match(/import\("@\/lib\/account-store"\)/g) ?? []).length, 0);
    assert.ok(!eagerGraph("app/api/native/v1/identity/login/route.ts").has("lib/account-store.ts"));
    const google = readFileSync("app/api/native/v1/identity/google/route.ts", "utf8");
    assert.match(google, /await import\("@\/lib\/account-store"\)/);
    assert.ok(!eagerGraph("app/api/native/v1/identity/google/route.ts").has("lib/account-store.ts"));
  });

  it("kosher-zmanim is loaded only by modules that compute times", () => {
    assert.doesNotMatch(readFileSync("lib/zmanim-core.ts", "utf8"), /^import /m);
    assert.match(readFileSync("lib/shabbos.ts", "utf8"), /from "@\/lib\/zmanim-core"/);
    assert.ok(!eagerGraph("data/itinerary.ts").has("npm:kosher-zmanim"));
    assert.ok(eagerGraph("lib/zmanim.ts").has("npm:kosher-zmanim"));
  });
});
