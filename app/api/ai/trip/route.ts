import { getAccountData } from "@/lib/account-core";
import { aiTripText, readAiLink, redactForAi } from "@/lib/ai-link-store";

export const dynamic = "force-dynamic";

/**
 * Read-only trip feed for ChatGPT, Claude and Gemini (D-06, F-059).
 * GET /api/ai/trip?token=...            JSON
 * GET /api/ai/trip?token=...&format=text plain text
 * No sign-in. Revoked tokens return 404. Emails and private documents are removed.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = (url.searchParams.get("token") || "").trim();
  const record = await readAiLink(token).catch(() => null);
  if (!record) return Response.json({ error: "This link is not active." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const data = await getAccountData(record.ownerEmail) as { itinerary?: unknown; trips?: { id: string; itinerary?: unknown; name?: string }[] } | null;
  const trip = data?.trips?.find((item) => item.id === record.tripId);
  const itinerary = trip?.itinerary ?? data?.itinerary;
  if (!itinerary) return Response.json({ error: "This link is not active." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const clean = redactForAi(itinerary);
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
  if (url.searchParams.get("format") === "text") {
    return new Response(aiTripText(clean), { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
  return Response.json({ readOnly: true, trip: clean }, { headers });
}
