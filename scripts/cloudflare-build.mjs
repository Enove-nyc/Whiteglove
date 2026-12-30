/**
 * The Cloudflare Workers build (`npm run build:cloudflare`).
 *
 * Production (Workers Builds on `ccr-91e8849e-yfbij3`) is unchanged: migrate,
 * copy the review packs into the database, then build with the R2 and D1 cache.
 *
 * A preview is every other branch. Workers Builds gives that build no
 * DATABASE_URL — the production connection is a secret on the production build
 * only — so the old script stopped at the migration and the preview never
 * existed. The preview also must not be handed that secret. Migrations and the
 * pack sync write to whatever database the URL names, and a preview that ran
 * them would be writing to production.
 *
 * So a preview build skips both writes, drops any database URL that was copied
 * in anyway, and builds with `WG_ISOLATED_PREVIEW`. That flag (open-next.config.ts)
 * keeps the production D1 tag cache off the preview. The preview binds its own
 * R2 incremental cache (whiteglove-cache-preview), so a cached page is not
 * rendered again on every request. Public pages still render from the files in
 * the repo. A preview that needs accounts or the directory at runtime wants
 * its own free Neon branch, set as a Preview secret, never this build and
 * never the production URL.
 */

import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

/** The branch Workers Builds deploys with `npm run deploy:cloudflare`. */
export const PRODUCTION_BRANCH = "ccr-91e8849e-yfbij3";

/**
 * @typedef {Record<string, string | undefined>} BuildEnv
 */

/**
 * After the OpenNext build, on every build (production and preview alike):
 * copy the prerendered public pages into the static assets, so they are
 * answered without starting Next (scripts/prerendered-assets.ts,
 * lib/prerendered-front.ts; free plan, 10 ms of CPU a request).
 *
 * @type {[string, string[]]}
 */
export const PRERENDERED_ASSETS_STEP = ["tsx", ["scripts/prerendered-assets.ts"]];
export const EXTENSION_ZIP_STEP = ["node", ["scripts/write-extension-zip.mjs"]];
export const SNAPSHOT_SHELLS_STEP = ["node", ["scripts/snapshot-public-pages.mjs"]];

/**
 * True only when Workers Builds itself says this is a non-production branch.
 * A local build, and a build with no branch name, keeps the production steps:
 * guessing "preview" and skipping the migration is how a real deploy would
 * ship without it.
 *
 * @param {BuildEnv} [env]
 * @returns {boolean}
 */
export function isIsolatedPreviewBuild(env = process.env) {
  if (env.WORKERS_CI !== "1") return false;
  const branch = typeof env.WORKERS_CI_BRANCH === "string" ? env.WORKERS_CI_BRANCH : "";
  return branch.length > 0 && branch !== PRODUCTION_BRANCH;
}

/**
 * The commands to run, and the environment they may see.
 *
 * @param {BuildEnv} [env]
 * @returns {{ isolated: boolean, env: BuildEnv, commands: [string, string[]][] }}
 */
export function commandsFor(env = process.env) {
  if (!isIsolatedPreviewBuild(env)) {
    return {
      isolated: false,
      env,
      commands: [
        ["npm", ["run", "db:migrate"]],
        ["tsx", ["scripts/sync-import-packs.ts"]],
        ["opennextjs-cloudflare", ["build"]],
        PRERENDERED_ASSETS_STEP,
        SNAPSHOT_SHELLS_STEP,
      ],
    };
  }
  const isolatedEnv = { ...env, WG_ISOLATED_PREVIEW: "1" };
  // Never forwarded, even when a preview build variable was set to the
  // production URL by mistake. The value is not logged.
  delete isolatedEnv.DATABASE_URL;
  delete isolatedEnv.DIRECT_URL;
  return {
    isolated: true,
    env: isolatedEnv,
    commands: [["opennextjs-cloudflare", ["build"]], PRERENDERED_ASSETS_STEP, SNAPSHOT_SHELLS_STEP],
  };
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", env });
    child.on("error", reject);
    child.on("exit", (code, signal) => resolve(signal ? 1 : (code ?? 1)));
  });
}

async function main() {
  const plan = commandsFor(process.env);
  if (plan.isolated) {
    const hadDatabaseUrl = Boolean(process.env.DATABASE_URL || process.env.DIRECT_URL);
    console.log(
      `[cloudflare-build] ${process.env.WORKERS_CI_BRANCH} is not the production branch. ` +
        "Skipping the database migration and the review-pack sync, and building with an isolated cache. " +
        (hadDatabaseUrl
          ? "A database URL was present and was not used."
          : "No database URL was set."),
    );
  }
  {
    const zipCode = await run(...EXTENSION_ZIP_STEP, plan.env);
    if (zipCode !== 0) return zipCode;
  }
  for (const [command, args] of plan.commands) {
    const code = await run(command, args, plan.env);
    if (code !== 0) return code;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
