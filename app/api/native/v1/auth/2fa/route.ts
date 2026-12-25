import { bearerOf, verifyAccessToken, rcmd } from "@/lib/traveler-identity";
import { newTotpSecret, openSecret, otpauthUri, sealSecret, totpMatches } from "@/lib/totp";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

type Stored = { enabled: boolean; secret?: string; pending?: string };

async function accountOf(request: Request): Promise<string | null> {
  const verified = await verifyAccessToken(bearerOf(request));
  if (!verified.ok) return null;
  return verified.value.accountEmail;
}

const key = (email: string) => "wgi:2fa:" + email.toLowerCase();

async function read(email: string): Promise<Stored> {
  const raw = await rcmd<string | null>(["GET", key(email)]);
  if (!raw) return { enabled: false };
  try { return JSON.parse(raw) as Stored; } catch { return { enabled: false }; }
}

async function write(email: string, value: Stored) {
  await rcmd(["SET", key(email), JSON.stringify(value)]);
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
    await rcmd(["DEL", key(email)]);
    return reply({ ok: true });
  }
  return reply({ error: "Choose begin, verify or disable." }, 400);
}
