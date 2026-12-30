import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { accountCookieName } from "@/lib/account-session";
import { getTripForIdentity, readSessionEmail, resolveTripShare } from "@/lib/account-core";
import { tripAccessByCode } from "@/lib/account-store";
import { bearerOf, mayUseShare, verifyAccessToken, webTravelerForDoor } from "@/lib/traveler-identity";
import { readWalletConfig, walletSaveUrl, type WalletItemType } from "@/lib/google-wallet";

export const dynamic = "force-dynamic";

function cookieReader(request: NextRequest) {
  return { get(name: string) { const value = request.cookies.get(name)?.value; return value ? { value } : undefined; } };
}

export async function GET(request: NextRequest) {
  const startedAt = performance.now();
  const url = request.nextUrl;
  const share = url.searchParams.get("share")?.trim() ?? "";
  const statusOnly = url.searchParams.get("status") === "1";
  if (!readWalletConfig()) {
    return NextResponse.json({ error: "wallet_unavailable" }, { status: 503, headers: { "cache-control": "private, no-store", "server-timing": `wallet;dur=${(performance.now() - startedAt).toFixed(2)}` } });
  }
  if (statusOnly) return NextResponse.json({ available: true }, { headers: { "cache-control": "private, no-store", "server-timing": `wallet;dur=${(performance.now() - startedAt).toFixed(2)}` } });

  const type = url.searchParams.get("type") as WalletItemType | null;
  const item = url.searchParams.get("item")?.trim() ?? "";
  if (!share || !item || (type !== "flight" && type !== "lodging" && type !== "activity")) {
    return NextResponse.json({ error: "Name the trip item." }, { status: 400 });
  }

  const resolved = await resolveTripShare(share);
  if (!resolved) return NextResponse.json({ error: "That trip is not here." }, { status: 404 });

  let allowed = false;
  const bearer = bearerOf(request);
  if (bearer) {
    const verified = await verifyAccessToken(bearer).catch(() => null);
    if (verified?.ok) {
      const { shareAtIssue, expiresAt: _expires, ...traveler } = verified.value;
      void _expires;
      allowed = await mayUseShare(traveler, share, shareAtIssue);
    }
  }
  const email = readSessionEmail((await cookies()).get(accountCookieName())?.value);
  if (!allowed && email) {
    const byCode = await tripAccessByCode(share, email);
    allowed = Boolean(byCode?.access.canView);
  }
  if (!allowed) {
    const traveler = await webTravelerForDoor(cookieReader(request), share).catch(() => null);
    allowed = Boolean(traveler);
  }
  if (!allowed) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  const trip = await getTripForIdentity(resolved.ownerEmail, resolved.tripId);
  if (!trip) return NextResponse.json({ error: "That trip is not here." }, { status: 404 });
  const kind = url.searchParams.get("kind") === "i" ? "i" : "t";
  const saveUrl = await walletSaveUrl(trip.itinerary, type, item, url.origin, "/" + kind + "/" + encodeURIComponent(share) + "/app");
  if (!saveUrl) return NextResponse.json({ error: "That item is not here." }, { status: 404 });
  return NextResponse.json({ saveUrl, itemId: item, type }, { headers: { "cache-control": "private, no-store" } });
}
