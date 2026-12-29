import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("share page inline script parses", () => {
  const source = readFileSync("lib/light-share-html.ts", "utf8");
  const start = source.indexOf("const script = ");
  assert.ok(start >= 0);
  const line = source.slice(start, source.indexOf("\n", start));
  const literal = line.slice("const script = ".length).replace(/;$/, "");
  const html = new Function("return " + literal)() as string;
  const body = html.replace(/^<script>/, "").replace(/<\/script>$/, "");
  assert.doesNotThrow(() => new Function(body));
  assert.match(body, /aria-label="Sign in"/);
});

test("worker entry installs AsyncLocalStorage before request modules", () => {
  const entry = readFileSync("cloudflare-entry.ts", "utf8");
  const als = entry.indexOf("AsyncLocalStorage ??=");
  const light = entry.indexOf("lib/trip-app-light");
  assert.ok(als > 0 && light > als);
});
