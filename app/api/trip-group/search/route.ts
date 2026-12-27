import { NextRequest } from "next/server";
import { getAccountData } from "@/lib/account-store";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { readTripChannels, readTripGroup } from "@/lib/trip-group-store";
import { rateLimit } from "@/lib/rate-limit";
import { groupKey } from "@/lib/trip-group-identity";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = (url.searchParams.get("code") ?? "").trim();
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const filter = url.searchParams.get("filter") ?? "all";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  if (!q) return reply({ error: "Write something to search for.", code: "bad_request" }, 400);
  if (!["all", "schedule", "documents", "messages"].includes(filter)) return reply({ error: "Choose a search filter.", code: "bad_request" }, 400);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:search:${groupKey(code)}:${groupKey(ip)}`, { limit: 60, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const access = await resolveTripGroupAccess(request, code);
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  const data = await getAccountData(access.family.ownerEmail);
  const trip = (data.trips ?? []).find((item) => item.id === access.family.tripId);
  const itinerary = trip?.travelerPublication?.itinerary ?? trip?.itinerary;
  const results: Array<Record<string, unknown>> = [];
  if (itinerary && (filter === "all" || filter === "schedule")) {
    for (const item of itinerary.activities ?? []) {
      if (![item.name, item.date, item.address].some((value) => (value ?? "").toLowerCase().includes(q))) continue;
      results.push({ type: "schedule", id: item.id, title: item.name, date: item.date || null, time: item.startTime || null, traveler: null, conversation: null });
    }
    for (const item of itinerary.lodging ?? []) {
      if (![item.name, item.checkIn, item.address].some((value) => (value ?? "").toLowerCase().includes(q))) continue;
      results.push({ type: "schedule", id: item.id, title: item.name, date: item.checkIn || null, time: item.checkInTime || null, checkInTime: item.checkInTime ?? null, traveler: null, conversation: null });
    }
    for (const item of itinerary.flights ?? []) {
      const title = [item.airline, item.flightNo, item.from, item.to].filter(Boolean).join(" ");
      if (![title, item.date].some((value) => (value ?? "").toLowerCase().includes(q))) continue;
      results.push({ type: "schedule", id: item.id, title, date: item.date || null, time: item.departTime || null, traveler: null, conversation: null });
    }
  }
  if (filter === "all" || filter === "messages") {
    const channels = await readTripChannels(access.member.group);
    for (const channel of channels) {
      const messages = await readTripGroup(access.member.group, channel.id);
      for (const message of messages) {
        if (!(message.text ?? "").toLowerCase().includes(q)) continue;
        results.push({ type: "messages", id: message.id, title: message.text, date: message.at.slice(0, 10), time: null, traveler: message.name, conversation: channel.label });
      }
    }
  }
  return reply({ query: q, filter, results });
}
