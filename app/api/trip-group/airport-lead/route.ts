import { NextRequest } from "next/server";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { rcmd } from "@/lib/traveler-identity";
import { sameOrigin } from "@/lib/secure-access";

export const dynamic = "force-dynamic";

const DEFAULT_LEAD = 180;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function key(group: string, memberId: string) {
  return `wgi:airport-lead:${group}:${memberId}`;
}

function validLead(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 30 && value <= 600;
}

async function readLead(group: string, memberId: string) {
  const raw = await rcmd<string | null>(["GET", key(group, memberId)]).catch(() => null);
  const value = raw == null ? NaN : Number(raw);
  return validLead(value) ? value : DEFAULT_LEAD;
}

export async function GET(request: NextRequest) {
  const code = (request.nextUrl.searchParams.get("code") ?? "").trim();
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  return reply({ leadMinutes: await readLead(access.member.group, access.member.id) });
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again.", code: "bad_origin" }, 403);
  const body = await request.json().catch(() => null) as { code?: unknown; leadMinutes?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  if (!validLead(body?.leadMinutes)) return reply({ error: "leadMinutes must be a whole number from 30 to 600.", code: "bad_request" }, 400);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  await rcmd(["SET", key(access.member.group, access.member.id), String(body.leadMinutes)]);
  return reply({ leadMinutes: body.leadMinutes });
}
