import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";
import { getAccountRecord, readSessionEmail } from "@/lib/account-core";
import { accountCookieName } from "@/lib/account-session";
import { readTwoFactor as read, writeTwoFactor as write, deleteTwoFactor as writeTwoFactorDelete } from "@/lib/two-factor";
import { newTotpSecret, openSecret, otpauthUri, sealSecret, totpMatches } from "@/lib/totp";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function accountOf(request: Request): Promise<string | null> {
  const bearer = bearerOf(request);
  if (bearer) {
    const verified = await verifyAccessToken(bearer);
    if (!verified.ok) return null;
    return verified.value.accountEmail;
  }
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(accountCookieName() + "="));
  const email = readSessionEmail(match ? decodeURIComponent(match.slice(accountCookieName().length + 1)) : undefined);
  if (!email) return null;
  const record = await getAccountRecord(email);
  return record ? email : null;
}

/** GET /api/native/v1/auth/2fa → {enabled} */
export async function GET(request: Request) {
  const email = await accountOf(request);
  if (!email) return reply({ error: "Sign in with your account." }, 401);
  const stored = await read(email);
  return reply({ enabled: stored.enabled === true });
}

/** POST {action:"begin"|"verify"|"disable", code?} */
export async function POST(request: Request) {
  const email = await accountOf(request);
  if (!email) return reply({ error: "Sign in with your account." }, 401);
  const body = await request.json().catch(() => null) as { action?: string; code?: string } | null;
  const action = body?.action;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const stored = await read(email);
  if (action === "begin") {
    const secret = newTotpSecret();
    await write(email, { enabled: stored.enabled === true, secret: stored.secret, pending: sealSecret(secret) });
    return reply({ secret, otpauthUri: otpauthUri(secret, email) });
  }
  if (action === "verify") {
    const pending = stored.pending ? openSecret(stored.pending) : null;
    if (!pending || !totpMatches(pending, code)) return reply({ error: "That code did not match.", ok: false }, 400);
    await write(email, { enabled: true, secret: sealSecret(pending) });
    return reply({ ok: true });
  }
  if (action === "disable") {
    const secret = stored.secret ? openSecret(stored.secret) : null;
    if (!stored.enabled || !secret || !totpMatches(secret, code)) return reply({ error: "That code did not match.", ok: false }, 400);
    await writeTwoFactorDelete(email);
    return reply({ ok: true });
  }
  return reply({ error: "Choose begin, verify or disable." }, 400);
}
