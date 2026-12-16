/** Hebrew wallet description shortened to match the en/es length and meaning, and the Hebrew profile tab stays "פרופיל". */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { WALLET_COPY } from "@/lib/trip-wallet-copy";
import { SHELL_COPY } from "@/lib/trip-page-copy";

describe("Hebrew wallet description", () => {
  it("is short, plural like the heading, and keeps the meaning of the en/es lines", () => {
    assert.equal(WALLET_COPY.he.descAccount, "פרטיים. נשמרים כאן ובחשבון שלכם.");
    assert.equal(WALLET_COPY.he.descDevice, "פרטיים. נשמרים במכשיר הזה.");
    for (const d of [WALLET_COPY.he.descAccount, WALLET_COPY.he.descDevice]) {
      assert.ok(d.length <= 42, d);
      assert.doesNotMatch(d, /רק לכם/, "the extra 'only for you' is dropped, as in en and es");
    }
    assert.match(WALLET_COPY.he.descAccount, /בחשבון שלכם/);
    assert.match(WALLET_COPY.he.descDevice, /במכשיר הזה/);
  });
});

describe("Hebrew profile tab label", () => {
  it("is פרופיל", () => {
    assert.equal(SHELL_COPY.he.tabs.profile, "פרופיל");
  });
  it("has no leftover long label anywhere in the website source", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) { if (!["node_modules", ".next", ".open-next", ".git", ".wrangler"].includes(e.name)) walk(p); }
        else if (/\.(ts|tsx|js|mjs|json)$/.test(e.name) && readFileSync(p, "utf8").includes("הפרופיל שלי")) hits.push(p);
      }
    };
    for (const d of ["app", "components", "lib"]) walk(d);
    assert.deepEqual(hits, []);
  });
});
