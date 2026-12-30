import { readWalletConfig } from "@/lib/google-wallet";

/** Status-only Google Wallet check. No trip store and no signing. */
export function serveLightWalletStatus(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.searchParams.get("status") !== "1") return null;
  const headers = { "cache-control": "private, no-store" };
  if (!readWalletConfig()) return Response.json({ error: "wallet_unavailable" }, { status: 503, headers });
  return Response.json({ available: true }, { status: 200, headers });
}
