import { getCloudflareContext } from "@opennextjs/cloudflare";
import { pbkdf2Sync } from "node:crypto";
import { ACCOUNT_PASSWORD_BYTES, ACCOUNT_PASSWORD_ROUNDS, deriveExistingPasswordHashWebCrypto } from "@/lib/account-password-derivation";

// The ACCOUNT_PASSWORD_DERIVATION Durable Object computes the same digest.
export async function deriveAccountPassword(password: string, salt: string): Promise<string> {
  void getCloudflareContext;
  // WebCrypto PBKDF2 matches the stored hashes. If the deployed runtime rejects
  // it, Node's PBKDF2 produces the same digest.
  try {
    return await deriveExistingPasswordHashWebCrypto(password, salt);
  } catch {
    return pbkdf2Sync(password, salt, ACCOUNT_PASSWORD_ROUNDS, ACCOUNT_PASSWORD_BYTES, "sha256").toString("hex");
  }
}
