/** Two-step sign-in (TOTP) state, shared by the app's 2FA route and both logins. */
import { rcmd } from "@/lib/traveler-identity";
import { openSecret, totpMatches } from "@/lib/totp";

export type TwoFactorStored = { enabled: boolean; secret?: string; pending?: string };

export const twoFactorKey = (email: string) => "wgi:2fa:" + email.toLowerCase();

export async function readTwoFactor(email: string): Promise<TwoFactorStored> {
  const raw = await rcmd<string | null>(["GET", twoFactorKey(email)]);
  if (!raw) return { enabled: false };
  try { return JSON.parse(raw) as TwoFactorStored; } catch { return { enabled: false }; }
}

export async function writeTwoFactor(email: string, value: TwoFactorStored) {
  await rcmd(["SET", twoFactorKey(email), JSON.stringify(value)]);
}

/** True when this account asks for a code at sign-in. A store error fails open only when nothing is stored. */
export async function twoFactorEnabled(email: string): Promise<boolean> {
  const stored = await readTwoFactor(email);
  return stored.enabled === true && Boolean(stored.secret);
}

export async function twoFactorCodeMatches(email: string, code: unknown): Promise<boolean> {
  if (typeof code !== "string") return false;
  const stored = await readTwoFactor(email);
  const secret = stored.enabled && stored.secret ? openSecret(stored.secret) : null;
  return Boolean(secret && totpMatches(secret, code.trim()));
}

export async function deleteTwoFactor(email: string) {
  await rcmd(["DEL", twoFactorKey(email)]);
}
