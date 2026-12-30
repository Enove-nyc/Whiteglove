#!/usr/bin/env node
/**
 * Deploy the current built Worker (.open-next/worker.js + assets including _wg-prerendered)
 * as a Cloudflare preview alias and attach preview-only secrets (WGI_CONFIG with WALLET,
 * ORS_API_KEY, PRO_ACCOUNTS; plus optional clever-orca Upstash, preview identity/session,
 * LiveKit, and preview CRON_SECRET). Never touches production secrets.
 *
 * Usage:
 *   node scripts/preview-deploy-keep-wallet.mjs --name web-release-7 --with-preview-bindings
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const nameIdx = args.indexOf("--name");
const aliasName = nameIdx !== -1 && args[nameIdx + 1] ? args[nameIdx + 1] : "web-release-7";
const withPreviewBindings = args.includes("--with-preview-bindings");

const cfg = {
  MEDIA_STORE: "r2",
  WGI_TRAVELER_CODES: "1",
  WGI_PREVIEW_BACKFILL_RESET: "1",
  WGI_PREVIEW_SCHEDULED_CRON: "0",
};

const walletPath = "/workspace/wgi-notes/secure/wallet-service-account.json";
if (existsSync(walletPath)) {
  const wallet = JSON.parse(readFileSync(walletPath, "utf8"));
  cfg.WALLET = {
    issuerId: "3388000000023268156",
    client_email: wallet.client_email,
    private_key: wallet.private_key,
  };
}

const orsPath = "/workspace/secrets/ors-key.txt";
if (existsSync(orsPath)) {
  const orsKey = readFileSync(orsPath, "utf8").trim();
  if (orsKey) cfg.ORS_API_KEY = orsKey;
}

cfg.PRO_ACCOUNTS = "whitegloveitineraries@gmail.com";
cfg.WGI_PREVIEW_ERROR_TEST = "1";

const secrets = { WGI_CONFIG: JSON.stringify(cfg) };

if (withPreviewBindings) {
  // Preview-only bindings (clever-orca Upstash + preview identity/session secrets + LiveKit + preview CRON_SECRET).
  // Never copies production secrets.
  const envPath = "/workspace/wgi-notes/secure/preview-combined-temp-2026-12-27.env";
  if (existsSync(envPath)) {
    const allowed = new Set([
      "UPSTASH_REDIS_REST_URL",
      "UPSTASH_REDIS_REST_TOKEN",
      "WGI_IDENTITY_SECRET",
      "WHITE_GLOVE_SESSION_SECRET",
    ]);
    for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (allowed.has(k) && v) secrets[k] = v;
    }
  }
  const lkPath = "/workspace/wgi-notes/secure/livekit-config.json";
  if (existsSync(lkPath)) {
    const lk = JSON.parse(readFileSync(lkPath, "utf8"));
    if (lk.LIVEKIT_CONFIG) {
      secrets.LIVEKIT_CONFIG = typeof lk.LIVEKIT_CONFIG === "string" ? lk.LIVEKIT_CONFIG : JSON.stringify(lk.LIVEKIT_CONFIG);
    }
  }
  // Preview-only CRON_SECRET (never /workspace/wgi-notes/secure/cron-secret.txt which is production!)
  const previewCronPath = "/workspace/wgi-notes/secure/cron-secret-preview.txt";
  if (existsSync(previewCronPath)) {
    const cronVal = readFileSync(previewCronPath, "utf8").trim();
    if (cronVal) secrets.CRON_SECRET = cronVal;
  }
}

console.log("[preview-deploy] alias:", aliasName);
console.log("[preview-deploy] WGI_CONFIG keys:", Object.keys(cfg).join(", "));
console.log("[preview-deploy] secret binding names:", Object.keys(secrets).join(", "));

const secretsPath = `/tmp/wgi-preview-secrets-${aliasName}.json`;
writeFileSync(secretsPath, JSON.stringify(secrets), { mode: 0o600 });
try {
  execFileSync("npx", ["wrangler", "preview", "--name", aliasName, "--secrets-file", secretsPath], { stdio: "inherit" });
} finally {
  try { unlinkSync(secretsPath); } catch { /* ignore */ }
}
