import { NextRequest, NextResponse } from "next/server";
import { requirePro } from "@/lib/pro-request";
import { proFeatureConfig } from "@/lib/pro";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const gate = await requirePro(request);
  if (!gate.ok) return gate.response;
  return NextResponse.json({ pro: true, features: proFeatureConfig() });
}
