import { getCloudflareContext } from "@opennextjs/cloudflare";
import { pbkdf2Sync } from "node:crypto";
import { ACCOUNT_PASSWORD_BYTES, ACCOUNT_PASSWORD_ROUNDS, deriveExistingPasswordHash } from "@/lib/account-password-derivation";

type PasswordBinding = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
};

// The ACCOUNT_PASSWORD_DERIVATION Durable Object computes the same digest.
// Deployed Workers reject WebCrypto PBKDF2 above 100,000 iterations, and the
// stored hashes use 120,000, so derivation stays on that object. The front
// layer answers login before Next starts, so the Worker stores its env here.
function passwordBinding(): PasswordBinding | undefined {
  const fromGlobal = (globalThis as { __wgiWorkerEnv?: { ACCOUNT_PASSWORD_DERIVATION?: PasswordBinding } }).__wgiWorkerEnv?.ACCOUNT_PASSWORD_DERIVATION;
  if (fromGlobal) return fromGlobal;
  try {
    return (getCloudflareContext().env as { ACCOUNT_PASSWORD_DERIVATION?: PasswordBinding }).ACCOUNT_PASSWORD_DERIVATION;
  } catch {
    return undefined;
  }
}

export async function deriveAccountPassword(password: string, salt: string): Promise<string> {
  void pbkdf2Sync;
  const binding = passwordBinding();
  if (binding) {
    const stub = binding.get(binding.idFromName(salt.slice(0, 2)));
    const response = await stub.fetch(new Request("https://account-password.internal/derive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password, salt }),
    }));
    if (response.ok) {
      const digest = await response.text();
      if (/^[a-f0-9]{128}$/.test(digest)) return digest;
    }
  }
  // No Durable Object in this runtime (Node tests), or it did not answer.
  // Pure JS PBKDF2 matches the stored hashes and is not subject to the
  // Workers WebCrypto 100,000-iteration cap. Node pbkdf2Sync is not used
  // here: the deployed runtime throws from it.
  return deriveExistingPasswordHash(password, salt);
}
