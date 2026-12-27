import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { accountCookieName, getCurrentAccountData, getTrips, resolveBusinessOwner } from "@/lib/account-store";

export const dynamic = "force-dynamic";

/** F-017: download the signed-in account's trip list as a JSON file. */
export async function GET() {
  const cookieStore = await cookies();
  const account = await getCurrentAccountData(cookieStore.get(accountCookieName())?.value);
  const email = account?.email ? await resolveBusinessOwner(account.email) : null;
  if (!email) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const trips = await getTrips(email);
  return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), trips }, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="white-glove-trips.json"',
      "Cache-Control": "private, no-store",
    },
  });
}
