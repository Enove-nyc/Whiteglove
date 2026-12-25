import { NextRequest, NextResponse } from "next/server";
import { accountCookieName, getCurrentAccountData } from "@/lib/account-store";
import { sameOrigin } from "@/lib/secure-access";
import { readTravelerProfile, writeTravelerProfile, type TravelerProfile } from "@/lib/traveler-profile-store";

export const dynamic = "force-dynamic";

/** The signed-in account's own traveler profile. Never returned to anyone else. */
async function who(request: NextRequest): Promise<string> {
  const account = await getCurrentAccountData(request.cookies.get(accountCookieName())?.value);
  return account?.email ?? "";
}

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: NextRequest) {
  const email = await who(request);
  if (!email) return reply({ error: "Please log in first." }, 401);
  const profile = await readTravelerProfile(email);
  return reply({ profile });
}

export async function PUT(request: NextRequest) {
  if (!sameOrigin(request)) return reply({ error: "That request did not come from this site." }, 403);
  const email = await who(request);
  if (!email) return reply({ error: "Please log in first." }, 401);
  const body = await request.json().catch(() => null) as Partial<TravelerProfile> | null;
  if (!body || typeof body !== "object") return reply({ error: "Could not save." }, 400);
  const profile = await writeTravelerProfile(email, body);
  return reply({ ok: true, profile });
}
