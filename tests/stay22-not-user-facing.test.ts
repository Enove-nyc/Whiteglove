import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const ROOT = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

function isAdmin(path: string): boolean {
  return path.includes("/app/admin/") || /\/components\/(Stay22Form|EarningsForm|TravelEssentialsForm|Admin)/.test(path);
}

function visibleStay22(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("{/*")) return false;
  if (/^import\b/.test(trimmed)) return false;
  // Display text, not module paths, hosts, or API partner ids.
  return /Stay22/.test(line);
}

describe("Stay22 is not shown to travelers", () => {
  it("does not appear as display text in public pages, components, or public files", () => {
    const files = [
      ...walk(join(ROOT, "app")),
      ...walk(join(ROOT, "components")),
      ...walk(join(ROOT, "public")),
      ...walk(join(ROOT, "data")),
    ].filter((path) => /\.(tsx|ts|txt|json|html)$/.test(path) && !isAdmin(path) && !path.includes("/app/api/"));
    const hits: string[] = [];
    for (const path of files) {
      readFileSync(path, "utf8").split("\n").forEach((line, index) => {
        if (visibleStay22(line)) hits.push(path.replace(ROOT + "/", "") + ":" + (index + 1) + " " + line.trim().slice(0, 140));
      });
    }
    assert.deepEqual(hits, []);
  });
});
