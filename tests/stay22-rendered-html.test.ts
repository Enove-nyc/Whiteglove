import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

describe("rendered public HTML does not name Stay22", () => {
  it("checks built HTML when a Cloudflare build is present", () => {
    const roots = [".open-next/assets", ".next/server/app"].map((dir) => join(process.cwd(), dir)).filter((dir) => existsSync(dir));
    if (!roots.length) return;
    const hits: string[] = [];
    for (const root of roots) {
      for (const path of walk(root)) {
        if (!path.endsWith(".html")) continue;
        if (path.includes("/admin")) continue;
        const html = readFileSync(path, "utf8");
        const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
        if (/Stay22/.test(text)) hits.push(path);
      }
    }
    assert.deepEqual(hits, []);
  });
});
