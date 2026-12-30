import type { NextRequest } from "next/server";
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  const { POST: handle } = await import("@/app/api/native/v1/password/forgot/route");
  return handle(request);
}
