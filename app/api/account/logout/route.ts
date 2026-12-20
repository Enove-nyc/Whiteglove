import { NextResponse } from "next/server";
import { accountCookieName } from "@/lib/account-core";
import { accountCookieFromHeader, revokeAccountCookie } from "@/lib/account-session-revocation";

/**
 * Log out. Besides clearing the browser cookie, the server revokes the session
 * id in this cookie and switches old-format cookies off for this account, so a
 * copy of the cookie made before logout stops working (Tester #567 B1).
 */
export async function POST(request: Request) {
  await revokeAccountCookie(accountCookieFromHeader(request.headers.get("cookie")));
  const response = NextResponse.json({ ok: true });
  response.cookies.set(accountCookieName(), "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return response;
}
