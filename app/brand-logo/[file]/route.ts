import { garamondLogoResponse } from "@/lib/garamond-logo";

/** Logo round 3 option 1 (Garamond W): serves the new logo and icon files kept as base64 in lib/garamond-logo.ts. */
export function GET(request: Request) {
  const path = new URL(request.url).pathname.replace(/^\/brand-logo/, "");
  return garamondLogoResponse(new Request(new URL(path, request.url), { method: request.method })) ?? new Response("Not found", { status: 404 });
}
