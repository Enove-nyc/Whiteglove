import { getCloudflareContext } from "@opennextjs/cloudflare";
import { pbkdf2Sync } from "node:crypto";
import { ACCOUNT_PASSWORD_BYTES, ACCOUNT_PASSWORD_ROUNDS } from "@/lib/account-password-derivation";

type PasswordBinding = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
};

export async function deriveAccountPassword(password: string, salt: string): Promise<string> {
  // Next.js development and other Node runtimes have no Worker binding.
  let binding: PasswordBinding | undefined;
  try {
    binding = (getCloudflareContext().env as { ACCOUNT_PASSWORD_DERIVATION?: PasswordBinding }).ACCOUNT_PASSWORD_DERIVATION;
  } catch {
    // Outside a Worker invocation, use Node's native implementation.
  }
  if (!binding) {
    return pbkdf2Sync(password, salt, ACCOUNT_PASSWORD_ROUNDS, ACCOUNT_PASSWORD_BYTES, "sha256").toString("hex");
  }
  const stub = binding.get(binding.idFromName(salt.slice(0, 2)));
  const response = await stub.fetch(new Request("https://account-password.internal/derive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password, salt }),
  }));
  if (!response.ok) throw new Error("Account password derivation is unavailable.");
  const digest = await response.text();
  if (!/^[a-f0-9]{128}$/.test(digest)) throw new Error("Invalid account password derivation response.");
  return digest;
}
