import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PRODUCTION_BRANCH, commandsFor, isIsolatedPreviewBuild } from "../scripts/cloudflare-build.mjs";

const PRODUCTION_URL = "postgresql://user:secret@ep-prod.neon.tech/neondb";

/** Satisfies the script's env argument without requiring NODE_ENV on every fixture. */
function buildEnv(partial: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return partial as NodeJS.ProcessEnv;
}

describe("Cloudflare preview builds do not touch a database", () => {
  it("treats only a named non-production Workers Builds branch as a preview", () => {
    assert.equal(isIsolatedPreviewBuild(buildEnv({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "polish/sitemap-this-domain-only" })), true);
    assert.equal(isIsolatedPreviewBuild(buildEnv({ WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" })), true);
    assert.equal(isIsolatedPreviewBuild(buildEnv({ WORKERS_CI: "1", WORKERS_CI_BRANCH: PRODUCTION_BRANCH })), false);
    // No branch name is not a guess: a production deploy must still migrate.
    assert.equal(isIsolatedPreviewBuild(buildEnv({ WORKERS_CI: "1" })), false);
    assert.equal(isIsolatedPreviewBuild(buildEnv({ WORKERS_CI_BRANCH: "polish/somewhere" })), false);
    assert.equal(isIsolatedPreviewBuild(buildEnv({})), false);
  });

  it("skips the migration and the pack sync, and drops any database URL", () => {
    const plan = commandsFor(buildEnv({
      WORKERS_CI: "1",
      WORKERS_CI_BRANCH: "polish/edge-cache-stale-while-revalidate",
      DATABASE_URL: PRODUCTION_URL,
      DIRECT_URL: PRODUCTION_URL,
      NEXT_PUBLIC_SITE_URL: "https://www.whitegloveitineraries.com",
    }));
    assert.equal(plan.isolated, true);
    assert.deepEqual(plan.commands, [["opennextjs-cloudflare", ["build"]], ["tsx", ["scripts/prerendered-assets.ts"]], ["node", ["scripts/snapshot-public-pages.mjs"]]]);
    const isolated = plan.env as Record<string, string | undefined>;
    assert.equal(isolated.WG_ISOLATED_PREVIEW, "1");
    assert.equal("DATABASE_URL" in isolated, false);
    assert.equal("DIRECT_URL" in isolated, false);
    assert.equal(isolated.NEXT_PUBLIC_SITE_URL, "https://www.whitegloveitineraries.com");
    assert.equal(JSON.stringify(plan).includes(PRODUCTION_URL), false);
  });

  it("keeps the production build on the migration, the pack sync and the database URL", () => {
    const env = buildEnv({ WORKERS_CI: "1", WORKERS_CI_BRANCH: PRODUCTION_BRANCH, DATABASE_URL: PRODUCTION_URL });
    const plan = commandsFor(env);
    assert.equal(plan.isolated, false);
    assert.equal(plan.env, env);
    assert.deepEqual(plan.commands, [
      ["npm", ["run", "db:migrate"]],
      ["tsx", ["scripts/sync-import-packs.ts"]],
      ["opennextjs-cloudflare", ["build"]],
      ["tsx", ["scripts/prerendered-assets.ts"]],
      ["node", ["scripts/snapshot-public-pages.mjs"]],
    ]);
  });

  it("is what Workers Builds runs, and the isolated preview uses its own R2 cache", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    assert.equal(pkg.scripts["build:cloudflare"], "node scripts/cloudflare-build.mjs");
    const config = readFileSync("open-next.config.ts", "utf8");
    assert.match(config, /WG_ISOLATED_PREVIEW === "1" \? incremental/);
    assert.match(readFileSync("wrangler.jsonc", "utf8"), /whiteglove-cache-preview/);
  });
});
