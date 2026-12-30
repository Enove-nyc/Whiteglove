#!/usr/bin/env node
/**
 * Create a free temporary Upstash database for Worker previews, seed QA data,
 * and set the preview Redis secrets. Run by hand. Never prints the token.
 *
 *   node scripts/preview-redis-reset.mjs --preview web-cpu-1 --secrets-dir <dir>
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseStartRedisMarkdown, refuseForeignWrite, refuseProductionTarget } from "./preview-redis-parse.mjs";

function argList(flag) {
  const out = [];
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === flag && process.argv[i + 1]) out.push(process.argv[i + 1]);
  }
  return out;
}
function arg(flag) {
  const all = argList(flag);
  return all[0] ?? "";
}

function loadEnvFile(path) {
  const env = {};
  if (!path) return env;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  }
  return env;
}

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const previews = argList("--preview");
  const secretsDir = arg("--secrets-dir");
  const identityEnv = arg("--identity-env");
  const accountsFile = arg("--accounts");
  const denyHosts = argList("--deny-host");
  if (!previews.length || !secretsDir) {
    console.error("Usage: node scripts/preview-redis-reset.mjs --preview <name> [--preview <name> ...] --secrets-dir <dir> [--dry-run] [--identity-env <file>] [--accounts <file>]");
    process.exit(1);
  }
  for (const name of previews) {
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name) || /production/i.test(name)) {
      throw new Error("Refusing a preview name that is empty, unsafe, or names production.");
    }
  }

  const fileEnv = { ...loadEnvFile(identityEnv), ...loadEnvFile(accountsFile) };
  const env = { ...process.env, ...fileEnv };
  refuseProductionTarget({ url: "https://preview-check.invalid", env, denyHosts });

  const accounts = (env.WGI_QA_TEST_ACCOUNTS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if (!accounts.map((item) => item.toLowerCase()).includes("enove@mail.grokbot.com")) {
    throw new Error("WGI_QA_TEST_ACCOUNTS must include enove@mail.grokbot.com.");
  }

  const idempotencyKey = randomUUID();
  const date = todayStamp();
  mkdirSync(secretsDir, { recursive: true, mode: 0o700 });

  let created = {
    url: "https://dry-run-preview.upstash.io",
    token: "dry-run-token",
    id: "dry-run",
    expiry: "",
    consoleUrl: "",
  };

  if (!dryRun) {
    const response = await fetch("https://upstash.com/start-redis", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
    });
    const markdown = await response.text();
    if (!response.ok) throw new Error("Upstash did not create a preview database.");
    created = parseStartRedisMarkdown(markdown);
  }

  refuseProductionTarget({ url: created.url, env, denyHosts });
  refuseForeignWrite(created.url, created.url);

  const envPath = resolve(secretsDir, `preview-upstash-${date}.env`);
  const mdPath = resolve(secretsDir, `preview-upstash-${date}.md`);
  const envBody = [
    `UPSTASH_REDIS_REST_URL=${created.url}`,
    `UPSTASH_REDIS_REST_TOKEN=${created.token}`,
    `UPSTASH_IDEMPOTENCY_KEY=${idempotencyKey}`,
    `UPSTASH_CONSOLE_URL=${created.consoleUrl}`,
    `UPSTASH_EXPIRY=${created.expiry}`,
    "",
  ].join("\n");
  const mdBody = [
    "# Preview Upstash. Do not commit.",
    `Endpoint: ${created.url}`,
    `Database id: ${created.id}`,
    `Idempotency key: ${idempotencyKey}`,
    `Console: ${created.consoleUrl}`,
    `Expiry: ${created.expiry}`,
    "Token: written only to the env file beside this note.",
    "",
  ].join("\n");
  if (!dryRun) {
    writeFileSync(envPath, envBody, { mode: 0o600 });
    chmodSync(envPath, 0o600);
    writeFileSync(mdPath, mdBody, { mode: 0o600 });
    chmodSync(mdPath, 0o600);
  }

  console.log("database " + (created.id || "(pending)"));
  console.log("expiry " + (created.expiry || "(none)"));
  console.log("accounts " + accounts.join(", "));

  if (!dryRun) {
    const seedEnv = {
      ...process.env,
      ...fileEnv,
      UPSTASH_REDIS_REST_URL: created.url,
      UPSTASH_REDIS_REST_TOKEN: created.token,
      WGI_PREVIEW_REDIS_CREATED_URL: created.url,
      WGI_QA_TEST_ACCOUNTS: accounts.join(","),
      WGI_PREVIEW_SEED_OUT: resolve(secretsDir, `preview-qa-seed-${date}.txt`),
    };
    refuseForeignWrite(seedEnv.UPSTASH_REDIS_REST_URL, created.url);
    const seeded = spawnSync("npx", ["tsx", "scripts/seed-preview-qa.ts"], {
      cwd: resolve(new URL("..", import.meta.url).pathname),
      env: seedEnv,
      stdio: "inherit",
    });
    if (seeded.status !== 0) throw new Error("QA seed failed.");

    for (const preview of previews) {
      for (const [name, value] of [["UPSTASH_REDIS_REST_URL", created.url], ["UPSTASH_REDIS_REST_TOKEN", created.token]]) {
        const put = spawnSync("npx", ["wrangler", "preview", "secret", "put", name, "--name", preview], {
          cwd: resolve(new URL("..", import.meta.url).pathname),
          input: value,
          stdio: ["pipe", "inherit", "inherit"],
        });
        if (put.status !== 0) throw new Error("Could not set preview secret " + name + " on " + preview + ".");
      }
    }
  } else {
    console.log("dry-run: skipped database create, Redis writes and preview secrets");
  }
}

main().catch((error) => {
  console.error(String(error instanceof Error ? error.message : error));
  process.exit(1);
});
