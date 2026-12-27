import { getCloudflareContext } from "@opennextjs/cloudflare";
import { pbkdf2Sync } from "node:crypto";
import { deriveExistingPasswordHashWebCrypto } from "@/lib/account-password-derivation";

type PasswordBinding = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
};

export async function deriveAccountPassword(password: string, salt: string): Promise<string> {
  // WebCrypto PBKDF2 produces the same digest as the stored hashes and as the
  // ACCOUNT_PASSWORD_DERIVATION Durable Object, without the extra round trip.
  void getCloudflareContext;
  void pbkdf2Sync;
  void (null as unknown as PasswordBinding);
  return deriveExistingPasswordHashWebCrypto(password, salt);
}
