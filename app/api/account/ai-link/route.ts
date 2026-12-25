import { cookies } from "next/headers";
import { accountCookieName, getCurrentAccountData } from "@/lib/account-store";
import { sameOrigin } from "@/lib/secure-access";
import { createAiLink, listAiLinks, readAiLink, revokeAiLink } from "@/lib/ai-link-store";

export const dynamic = "force-dynamic";

async function ownerEmail(): Promise<string> {
  const account = await getCurrentAccountData((await cookies()).get(accountCookieName())?.value);
  return account?.email ?? "";
}

function tripsOf(data: { trips?: { id: string }[]; activeTripId?: string } | null) {
  return data?.trips ?? [];
}

/** Create, list or revoke a read-only AI assistant link for one of the signed-in owner's trips. */
export async function GET() {
  const email = await ownerEmail();
  if (!email) return Response.json({ error: "Please log in first." }, { status: 401 });
  const tokens = await listAiLinks(email);
  const links = [];
  for (const token of tokens) {
    const record = await readAiLink(token);
    if (record) links.push({ token, tripId: record.tripId, createdAt: record.createdAt, url: "/api/ai/trip?token=" + token });
  }
  return Response.json({ links }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Please open your account again." }, { status: 403 });
  const account = await getCurrentAccountData((await cookies()).get(accountCookieName())?.value);
  if (!account?.email) return Response.json({ error: "Please log in first." }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { tripId?: string };
  const trips = tripsOf(account.data as { trips?: { id: string }[] });
  const tripId = (body.tripId || (account.data as { activeTripId?: string }).activeTripId || trips[0]?.id || "open").trim();
  if (trips.length && tripId !== "open" && !trips.some((trip) => trip.id === tripId)) {
    return Response.json({ error: "That trip is not in this account." }, { status: 404 });
  }
  const token = await createAiLink(account.email, tripId);
  return Response.json({ token, tripId, url: "/api/ai/trip?token=" + token }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Please open your account again." }, { status: 403 });
  const email = await ownerEmail();
  if (!email) return Response.json({ error: "Please log in first." }, { status: 401 });
  const url = new URL(request.url);
  const body = await request.json().catch(() => ({})) as { token?: string };
  const token = (body.token || url.searchParams.get("token") || "").trim();
  const ok = await revokeAiLink(email, token);
  if (!ok) return Response.json({ error: "That link is not active." }, { status: 404 });
  return Response.json({ ok: true });
}
