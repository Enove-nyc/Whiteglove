import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { accountCookieName } from "@/lib/account-session";
import { getTripForIdentity, readSessionEmail, resolveTripShare } from "@/lib/account-core";
import { tripAccessFor } from "@/lib/account-store";
import { webTravelerForDoor } from "@/lib/traveler-identity";
import { readWalletConfig, walletSaveUrl, type WalletItemType } from "@/lib/google-wallet";

export const dynamic = "force-dynamic";

function cookieReader(request: NextRequest) {
  return { get(name: string) { const value = request.cookies.get(name)?.value; return value ? { value } : undefined; } };
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const share = url.searchParams.get("share")?.trim() ?? "";
  const statusOnly = url.searchParams.get("status") === "1";
  if (!readWalletConfig()) {
    return NextResponse.json({ error: "wallet_unavailable" }, { status: 503, headers: { "cache-control": "private, no-store" } });
  }
  if (statusOnly) return NextResponse.json({ available: true }, { headers: { "cache-control": "private, no-store" } });

  const type = url.searchParams.get("type") as WalletItemType | null;
  const item = url.searchParams.get("item")?.trim() ?? "";
  if (!share || !item || (type !== "flight" && type !== "lodging" && type !== "activity")) {
    return NextResponse.json({ error: "Name the trip item." }, { status: 400 });
  }

  const resolved = await resolveTripShare(share);
  if (!resolved) return NextResponse.json({ error: "That trip is not here." }, { status: 404 });

  const email = readSessionEmail((await cookies()).get(accountCookieName())?.value);
  let allowed = false;
  if (email) {
    const access = await tripAccessFor(resolved.ownerEmail, email);
    allowed = access.canView || email.trim().toLowerCase() === resolved.ownerEmail;
    if (!allowed) {
      const byCode = await import("@/lib/account-store").then((m) => m.tripAccessByCode(share, email));
      allowed = Boolean(byCode?.access.canView);
    }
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
