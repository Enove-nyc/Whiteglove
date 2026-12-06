import { NextResponse, type NextRequest } from "next/server";
import { duffelRefusal } from "@/lib/duffel-guard";
import { duffelBearer } from "@/lib/duffel-token";
import { duffelApiHeaders } from "@/lib/duffel-api";
import { mapStayReview } from "@/lib/duffel-stay-review";
import { rateLimit, requesterKey } from "@/lib/rate-limit";

export async function stayReview(request: NextRequest, step: "rates" | "quote") {
  const refused = await duffelRefusal(request, { privateBooking: true });
  if (refused) return NextResponse.json({ message: refused.error }, { status: refused.status });
  const access = duffelBearer(request.headers);
  if (!access.ok) return NextResponse.json({ message: access.message }, { status: 503 });
  const limited = await rateLimit("stays-" + step + ":" + requesterKey(request.headers), { limit: 20, windowSeconds: 60 });
  if (!limited.ok) return NextResponse.json({ message: "Please wait before checking another room." }, { status: 429 });
  const body = await request.json().catch(() => null);
  const id = step === "rates" ? body?.resultId : body?.rateId;
  const pattern = step === "rates" ? /^srr_[A-Za-z0-9_-]{1,100}$/ : /^rat_[A-Za-z0-9_-]{1,100}$/;
  if (typeof id !== "string" || !pattern.test(id)) return NextResponse.json({ message: "Select a hotel room first." }, { status: 400 });
  const url = step === "rates" ? `https://api.duffel.com/stays/search_results/${encodeURIComponent(id)}/actions/fetch_all_rates` : "https://api.duffel.com/stays/quotes";
  try {
    const response = await fetch(url, { method: "POST", headers: duffelApiHeaders(access.token), cache: "no-store", signal: AbortSignal.timeout(30000), ...(step === "quote" ? { body: JSON.stringify({ data: { rate_id: id } }) } : {}) });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.data?.id) return NextResponse.json({ message: "The room or rate could not be confirmed. Please search again." }, { status: 409 });
    return NextResponse.json({ review: mapStayReview(result.data), testMode: access.kind === "test" });
  } catch {
    return NextResponse.json({ message: "The hotel did not respond. Please try again." }, { status: 502 });
  }
}
