import { NextRequest } from "next/server";
import { getAccountData } from "@/lib/account-store";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { readTripChannels, readTripGroup } from "@/lib/trip-group-store";
import { rateLimit } from "@/lib/rate-limit";
import { familyChatMember, groupKey } from "@/lib/trip-group-identity";
import { ensureRoster } from "@/lib/traveler-identity";
import { realGuestRole, walletHiddenFor } from "@/lib/trip-sharing";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { TRIP_COPY } from "@/lib/trip-page-copy";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = (url.searchParams.get("code") ?? "").trim();
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const filter = url.searchParams.get("filter") ?? "all";
  if (code === SAMPLE_TRIP_CODE) return sampleSearch(q, filter);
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

  if (itinerary && (filter === "all" || filter === "documents")) {
    const ownerId = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "").id;
    const isOwner = access.member.id === ownerId || (access.senderEmail !== "" && access.senderEmail.trim().toLowerCase() === access.family.ownerEmail.trim().toLowerCase());
    const roster = await ensureRoster(access.family.ownerEmail, access.family.tripId).catch(() => null);
    const member = roster?.members.get(access.member.id);
    const editor = isOwner || member?.role === "co-organizer" || member?.role === "organizer" || (trip ? realGuestRole(trip, member?.travelerId ?? null) === "edit" : false);
    const hidden = !isOwner && await walletHiddenFor(access.family.ownerEmail, access.family.tripId, { participantId: access.member.id, travelerId: member?.travelerId ?? null, email: access.senderEmail || null }).catch(() => false);
    const bags = [
      ...(itinerary.activities ?? []),
      ...(itinerary.lodging ?? []),
      ...(itinerary.flights ?? []),
    ];
    for (const item of bags) {
      for (const file of item.attachments ?? []) {
        if (hidden) continue;
        const mine = Boolean(member?.travelerId && file.travelerId === member.travelerId);
        if (!editor && file.shared !== true && !mine) continue;
        if (!editor && file.travelerId && file.travelerId !== member?.travelerId) continue;
        const title = file.name || "Document";
        if (!title.toLowerCase().includes(q) && !(file.note ?? "").toLowerCase().includes(q)) continue;
        results.push({ type: "documents", id: file.id, title, date: (file.addedAt ?? "").slice(0, 10) || null, time: null, traveler: null, conversation: null });
      }
    }
  }
  return reply({ query: q, filter, results });
}

function sampleSearch(q: string, filter: string) {
  if (!q) return reply({ error: "Write something to search for.", code: "bad_request" }, 400);
  if (!["all", "schedule", "documents", "messages"].includes(filter)) return reply({ error: "Choose a search filter.", code: "bad_request" }, 400);
  const results: Array<Record<string, unknown>> = [];
  if (filter === "all" || filter === "schedule") {
    for (const item of SAMPLE_ITINERARY.activities ?? []) {
      if (![item.name, item.date, item.address].some((value) => (value ?? "").toLowerCase().includes(q))) continue;
      results.push({ type: "schedule", id: item.id, title: item.name, date: item.date || null, time: item.startTime || null, traveler: null, conversation: null });
    }
    for (const item of SAMPLE_ITINERARY.lodging ?? []) {
      if (![item.name, item.checkIn, item.address].some((value) => (value ?? "").toLowerCase().includes(q))) continue;
      results.push({ type: "schedule", id: item.id, title: item.name, date: item.checkIn || null, time: item.checkInTime || null, traveler: null, conversation: null });
    }
    for (const item of SAMPLE_ITINERARY.flights ?? []) {
      const title = [item.airline, item.flightNo, item.from, item.to].filter(Boolean).join(" ");
      if (![title, item.date].some((value) => (value ?? "").toLowerCase().includes(q))) continue;
      results.push({ type: "schedule", id: item.id, title, date: item.date || null, time: item.departTime || null, traveler: null, conversation: null });
    }
  }
  if (filter === "all" || filter === "messages") {
    for (const [channel, lines] of Object.entries(TRIP_COPY.en.samples)) {
      lines.forEach((text, index) => {
        if (!text.toLowerCase().includes(q)) return;
        results.push({ type: "messages", id: channel + ":" + index, title: text, date: null, time: null, traveler: index === 0 ? "Miriam" : "David", conversation: TRIP_COPY.en.channels[channel] ?? channel });
      });
    }
  }
  if ((filter === "all" || filter === "documents") && "sample boarding pass".includes(q)) {
    results.push({ type: "documents", id: "lake-como-demo-pass", title: "Sample boarding pass", date: null, time: null, traveler: null, conversation: null });
  }
  return reply({ query: q, filter, results });
}
