/**
 * Deploy a Cloudflare Workers preview without dropping WGI_CONFIG secrets
 * (WALLET, ORS_API_KEY, PRO_ACCOUNTS) or preview-only runtime bindings.
 *
 * Usage:
 *   node scripts/preview-deploy-keep-wallet.mjs [--name web-pro-1] [--with-preview-bindings]
 *
 * Never prints config values, tokens, or private keys. Never reads production
 * secrets such as AERODATABOX_API_KEY.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
let aliasName = "web-cold-start";
let withPreviewBindings = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--name" && args[i + 1]) {
    aliasName = args[++i];
  } else if (args[i] === "--with-preview-bindings") {
    withPreviewBindings = true;
  }
}

const root = resolve(new URL("..", import.meta.url).pathname);
const wrangler = readFileSync(resolve(root, "wrangler.jsonc"), "utf8");
const match = /"WGI_CONFIG":\s*"((?:\\.|[^"\\])*)"/.exec(wrangler);
if (!match) {
  console.error("preview WGI_CONFIG var not found");
  process.exit(1);
}
const cfg = JSON.parse(JSON.parse(`"${match[1]}"`));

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

const secrets = { WGI_CONFIG: JSON.stringify(cfg) };

if (withPreviewBindings) {
  // Preview-only bindings (clever-orca Upstash + preview identity/session secrets + LiveKit).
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
}

console.log("[preview-deploy] alias:", aliasName);
console.log("[preview-deploy] WGI_CONFIG keys:", Object.keys(cfg).join(", "));
console.log("[preview-deploy] secret binding names:", Object.keys(secrets).join(", "));

const secretsPath = `/tmp/wgi-preview-secrets-${aliasName}.json`;
writeFileSync(secretsPath, JSON.stringify(secrets), { mode: 0o600 });
chmodSync(secretsPath, 0o600);
const result = spawnSync("npx", ["wrangler", "preview", "--name", aliasName, "--secrets-file", secretsPath], {
  cwd: root,
  stdio: "inherit",
});
if (result.status === 0) {
  // Ensure WGI_CONFIG (and any preview secrets) are registered on the preview alias itself.
  const secResult = spawnSync("npx", ["wrangler", "preview", "secret", "bulk", secretsPath, "--name", aliasName], {
    cwd: root,
    stdio: "inherit",
  });
  if (secResult.status !== 0) {
    console.error("[preview-deploy] warning: secret bulk exited", secResult.status);
  }
}
try { unlinkSync(secretsPath); } catch {}
process.exit(result.status ?? 1);
