import { NextRequest, NextResponse } from "next/server";
import { orsChain } from "@/lib/ors-drive";
import { getWgiSetting } from "@/lib/wgi-config";
import { isValidAccessToken } from "@/lib/secure-access";

// Is OpenRouteService answering for driving times?

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FROM = { lat: 50.0647, lng: 19.945, name: "Kraków" };
const TO = { lat: 50.2511, lng: 22.4226, name: "Leżajsk" };

function admin(request: NextRequest) {
  return isValidAccessToken("admin", request.cookies.get("white_glove_admin")?.value);
}

export async function GET(request: NextRequest) {
  if (!admin(request)) return NextResponse.json({ error: "Please sign in as an administrator." }, { status: 401 });

  const key = getWgiSetting("ORS_API_KEY")?.trim();
  if (!key) {
    return NextResponse.json({
      keySet: false,
      ok: false,
      engine: "none",
      advice: "ORS_API_KEY is not set. Driving times fall back to the planner's own estimate.",
    });
  }

  try {
    const minutes = await orsChain([FROM, TO], AbortSignal.timeout(12_000));
    if (!minutes?.[0]) {
      return NextResponse.json({
        keySet: true,
        ok: false,
        engine: "ors",
        advice: "OpenRouteService did not return a driving time.",
      });
    }
    const rounded = Math.round(minutes[0]);
    return NextResponse.json({
      keySet: true,
      ok: true,
      engine: "ors",
      route: `${FROM.name} → ${TO.name}`,
      minutes: rounded,
      readable: `${Math.floor(rounded / 60)} h ${rounded % 60} m`,
      advice: "Working. Planner driving times are OpenRouteService estimates, without live traffic.",
    });
  } catch {
    return NextResponse.json({
      keySet: true,
      ok: false,
      engine: "ors",
      advice: "OpenRouteService could not be reached.",
    });
  }
}
