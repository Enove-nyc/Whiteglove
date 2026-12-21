import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

/**
 * The scheduled cron must not evaluate the request path (production 3b497a77:
 * 51 ms of CPU on a run with nothing due, free limit 10 ms). The entry loads
 * only the Durable Object classes at startup and lib/light-cron.ts when the
 * timer fires.
 */

function staticImports(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm)) out.push(m[1] || m[2]);
  return out;
}

function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith(".")) base = join(dirname(from), spec);
  else return null;
  for (const ext of ["", ".ts", ".tsx", ".js", "/index.ts"]) {
    const p = base + ext;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

function graph(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of staticImports(f)) {
      const r = resolve(f, spec);
      if (r) stack.push(r);
      else if (!spec.startsWith(".") && !spec.startsWith("@/")) seen.add("pkg:" + spec);
    }
  }
  return seen;
}

test("wrangler starts the thin entry", () => {
  assert.match(readFileSync("wrangler.jsonc", "utf8"), /"main":\s*"cloudflare-entry\.ts"/);
});

test("the entry's startup graph is only the two Durable Object classes", () => {
  const g = [...graph("cloudflare-entry.ts")].sort();
  assert.deepEqual(g, ["cloudflare-entry.ts", "lib/account-password-derivation.ts", "lib/quick-add-limits.ts", "pkg:fast-sha256"]);
});

test("the cron module and the prepared-send module still import nothing", () => {
  assert.deepEqual(staticImports("lib/light-cron.ts"), []);
  assert.deepEqual(staticImports("lib/time-to-leave-send.ts"), []);
});

test("the entry exports the Durable Objects, forwards fetch, and runs the light cron on schedule", () => {
  const src = readFileSync("cloudflare-entry.ts", "utf8");
  assert.match(src, /export \{ QuickAddLimits \} from "\.\/lib\/quick-add-limits"/);
  assert.match(src, /export \{ AccountPasswordDerivation \} from "\.\/lib\/account-password-derivation"/);
  assert.match(src, /const SITE_WORKER = "\.\/cloudflare-worker"/);
  assert.match(src, /import\(SITE_WORKER\)/);
  assert.match(src, /worker\.fetch\(request, env, ctx\)/);
  const scheduled = src.slice(src.indexOf("async scheduled("));
  assert.match(scheduled, /copyEnvToProcess/);
  assert.match(scheduled, /import\("\.\/lib\/light-cron"\)/);
  assert.doesNotMatch(scheduled, /cloudflare-worker|open-next/);
});

test("the request path keeps its own behavior: cloudflare-worker still guards fetch and answers the light cron endpoint", () => {
  const src = readFileSync("cloudflare-worker.ts", "utf8");
  assert.match(src, /worker\.fetch = async/);
  assert.match(src, /serveLightCron/);
  assert.match(src, /AsyncLocalStorage \?\?= AsyncLocalStorage/);
});
