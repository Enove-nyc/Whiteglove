/**
 * Deploy the web-cold-start preview without dropping the Wallet block.
 *
 * wrangler preview copies secrets from the previous preview deployment only
 * when the new deployment does not already define that name. previews.vars
 * defines WGI_CONFIG, so a plain `wrangler preview` replaces the preview
 * secret WGI_CONFIG (which holds WALLET) with the committed var that has no
 * Wallet block.
 *
 * This script merges WALLET into the preview WGI_CONFIG and passes it back
 * with --secrets-file, so the secret is uploaded with the deployment.
 * It never prints config values or the private key.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const wrangler = readFileSync(resolve(root, "wrangler.jsonc"), "utf8");
const match = /"WGI_CONFIG":\s*"((?:\\.|[^"\\])*)"/.exec(wrangler);
if (!match) {
  console.error("preview WGI_CONFIG var not found");
  process.exit(1);
}
const cfg = JSON.parse(JSON.parse(`"${match[1]}"`));
const wallet = JSON.parse(readFileSync("/workspace/wgi-notes/secure/wallet-service-account.json", "utf8"));
cfg.WALLET = {
  issuerId: "3388000000023268156",
  client_email: wallet.client_email,
  private_key: wallet.private_key,
};
const orsKey = readFileSync("/workspace/secrets/ors-key.txt", "utf8").trim();
if (orsKey) cfg.ORS_API_KEY = orsKey;
const secretsPath = "/tmp/wgi-preview-secrets-deploy.json";
writeFileSync(secretsPath, JSON.stringify({ WGI_CONFIG: JSON.stringify(cfg) }), { mode: 0o600 });
chmodSync(secretsPath, 0o600);
const result = spawnSync("npx", ["wrangler", "preview", "--name", "web-cold-start", "--secrets-file", secretsPath], {
  cwd: root,
  stdio: "inherit",
});
try { unlinkSync(secretsPath); } catch {}
process.exit(result.status ?? 1);
