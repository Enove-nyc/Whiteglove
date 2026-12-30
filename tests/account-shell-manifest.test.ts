import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const htmlPath = join(root, ".open-next/assets/_wg-prerendered/static-variant/account.html");
const manifestPath = join(root, ".next/server/app/static-variant/account/page_client-reference-manifest.js");

function assets(text: string, pattern: RegExp): string[] {
  const seen: string[] = [];
  for (const match of text.matchAll(pattern)) {
    const value = match[0].replace(/\\+$/, "");
    if (!seen.includes(value)) seen.push(value);
  }
  return seen;
}

test("the prerendered account shell script list matches its own build manifest", { skip: !existsSync(htmlPath) || !existsSync(manifestPath) }, () => {
  const html = readFileSync(htmlPath, "utf8");
  const manifest = readFileSync(manifestPath, "utf8");
  const shellScripts = assets(html, /\/_next\/static\/[^"'\\\s>]+/g);
  const manifestScripts = assets(manifest, /static\/chunks\/[^"']+/g).map((item) => "/_next/" + item);
  assert.ok(manifestScripts.length > 0);
  for (const script of manifestScripts) {
    assert.ok(shellScripts.includes(script), script + " is in the account manifest but not the shell");
  }
  for (const script of shellScripts) {
    const file = join(root, ".open-next/assets", script);
    assert.ok(existsSync(file), script + " is missing from assets");
  }
  assert.match(html, /Welcome, Traveler\./);
});
