import { NextRequest, NextResponse } from "next/server";
import { getMediaFile } from "@/lib/media";
import { isValidAccessToken } from "@/lib/secure-access";
import { getSupportMessage } from "@/lib/support-store";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** A support message's photo, for the admin Messages screen only. GET /api/media never serves it. */
export async function GET(request: NextRequest) {
  if (!isValidAccessToken("admin", request.cookies.get("white_glove_admin")?.value)) {
    return NextResponse.json({ error: "Please sign in as an administrator." }, { status: 401, headers: NO_STORE });
  }
  const message = await getSupportMessage(request.nextUrl.searchParams.get("id") ?? "").catch(() => null);
  const file = message?.photoMediaId ? await getMediaFile(message.photoMediaId).catch(() => null) : null;
  if (!file || file.scope?.kind !== "support") return NextResponse.json({ error: "Not found." }, { status: 404, headers: NO_STORE });
  return new NextResponse(file.bytes as BodyInit, { headers: { ...NO_STORE, "Content-Type": "image/jpeg", "Content-Disposition": "inline" } });
}
