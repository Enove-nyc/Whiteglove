import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { accountCookieName, accountChatTrips, deleteAccount, readSessionEmail } from "@/lib/account-store";
import { deleteWalletOwner, memberWalletOwner } from "@/lib/account-wallet-store";
import { deletePacking } from "@/lib/packing-checklist-store";
import { familyChatMember } from "@/lib/trip-group-identity";

export async function POST() {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(accountCookieName())?.value;
  const email = readSessionEmail(cookie);
  if (!email) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  // The account's Wallet files, and this account's packing ticks on each trip
  // it planned or was invited to, go before the account record itself.
  await deleteWalletOwner(email);
  for (const trip of await accountChatTrips(email).catch(() => [])) {
    const m = familyChatMember(trip.ownerEmail, trip.tripId, email, "");
    await deletePacking(m.group, m.id).catch(() => false);
    await deleteWalletOwner(memberWalletOwner(m.group, m.id)).catch(() => 0);
  }
  const result = await deleteAccount(email);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  const response = NextResponse.json({ ok: true });
  response.cookies.set(accountCookieName(), "", { maxAge: 0, path: "/" });
  return response;
}
