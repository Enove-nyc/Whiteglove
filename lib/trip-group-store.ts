import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { TripGroupMember } from "./trip-group-identity";
import { MAX_CUSTOM_CHANNELS, MAX_TRAVELER_CUSTOM_CHANNELS, TRIP_CHAT_CHANNELS, isDefaultChannel, type TripChatChannel, type TripChatChannelInfo } from "./trip-chat-channels";

export type TripGroupMessage = {
  id: string; memberId: string; name: string; text: string; at: string; channel?: TripChatChannel;
  /** Absent on a text message (every message before 2.0.3). "call" is a call-history entry written by the server (2.0.6), shown only to clients that ask for it (lib/trip-chat-call-entries.ts). */
  kind?: "image" | "audio" | "call" | "file" | "video" | "location" | "contact" | "poll";
  /** The file in /api/media, private to this trip's chat. */
  mediaId?: string;
  /** A voice note's length. */
  durationMs?: number;
  fileName?: string;
  bytes?: number;
  contentType?: string;
  lat?: number;
  lng?: number;
  phone?: string;
  pollId?: string;
  question?: string;
  multiple?: boolean;
  options?: Array<{ text: string; votes: number; voters: Array<{ id: string; name: string }> }>;
  closed?: boolean;
  pinned?: boolean;
  linkedItem?: { kind: string; id: string; title: string };
  /** Optional pinned itinerary stop. Snapshot taken when the message was sent. */
  itemRef?: { itemId: string; day: number; title: string; time: string | null };
};
/** What a send adds beyond who sent it: the text (or caption) and any file. */
export type TripGroupContent = {
  text: string;
  kind?: "image" | "audio" | "file" | "video" | "location" | "contact" | "poll";
  mediaId?: string;
  durationMs?: number;
  name?: string;
  bytes?: number;
  contentType?: string;
  lat?: number;
  lng?: number;
  phone?: string;
  pollId?: string;
  question?: string;
  multiple?: boolean;
  options?: Array<{ text: string; votes: number; voters: Array<{ id: string; name: string }> }>;
  closed?: boolean;
  itemRef?: { itemId: string; day: number; title: string; time: string | null };
};

// Messages belong to a trip, never to an address book or a private inbox.
// A Redis list avoids lost messages when two travelers send at once.
async function command<T>(args: (string | number)[]): Promise<T> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Trip chat is unavailable.");
  const response = await fetch(url.replace(/\/$/, ""), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args), cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Trip chat is unavailable.");
  const data = await response.json() as { result: T; error?: string };
  if (data.error) throw new Error("Trip chat is unavailable.");
  return data.result;
}
// Preserve the original General key so existing conversations need no migration.
function conversationKey(group: string, channel: TripChatChannel): string {
  return `white-glove:trip-group:${group}${channel === "general" ? "" : ":" + channel}`;
}
const NEWEST_MESSAGES = 60;
const parsedMessages = new Map<string, { raw: string; messages: TripGroupMessage[] }>();

function messages(rows: string[], channel: TripChatChannel): TripGroupMessage[] {
  const raw = rows.join("\n");
  const key = channel;
  const cached = parsedMessages.get(key + "\n" + raw.length);
  if (cached && cached.raw === raw) return cached.messages.map((message) => ({ ...message }));
  const parsed = rows.map(row => ({ ...JSON.parse(row) as TripGroupMessage, channel }));
  if (parsedMessages.size > 40) parsedMessages.clear();
  parsedMessages.set(key + "\n" + raw.length, { raw, messages: parsed });
  return parsed;
}
export async function readTripGroup(group: string, channel: TripChatChannel = "general"): Promise<TripGroupMessage[]> {
  return messages(await command<string[]>(["LRANGE", conversationKey(group, channel), -NEWEST_MESSAGES, -1]), channel);
}
/** The newest General message. With skipCalls, call-history entries (kind "call") are passed over, for clients that do not draw them. */
export async function newestTripGroupMessage(group: string, skipCalls = false): Promise<TripGroupMessage | null> {
  if (skipCalls) {
    const rows = await command<string[]>(["LRANGE", conversationKey(group, "general"), -20, -1]);
    for (let i = rows.length - 1; i >= 0; i--) {
      const message = JSON.parse(rows[i]) as TripGroupMessage;
      if (message.kind !== "call") return message;
    }
    return null;
  }
  const row = await command<string | null>(["LINDEX", conversationKey(group, "general"), -1]);
  return row ? JSON.parse(row) as TripGroupMessage : null;
}

/** A quiet conversation returns null without transferring the entire Redis list. */
export async function pollTripGroup(group: string, channel: TripChatChannel, after: string): Promise<TripGroupMessage[] | null> {
  const rows = await command<string[] | null>(["EVAL",
    "local last=redis.call('LINDEX',KEYS[1],-1); if last and cjson.decode(last).id==ARGV[1] then return false end; return redis.call('LRANGE',KEYS[1],-60,-1)",
    1, conversationKey(group, channel), after,
  ]);
  return rows === null ? null : messages(rows, channel);
}
export async function sendTripGroup(member: TripGroupMember, text: string, channel: TripChatChannel = "general"): Promise<TripGroupMessage[]> {
  return (await sendTripGroupMessage(member, { text }, channel)).messages;
}

/** How long a client's message id is remembered: a retry days later still finds it. */
export const CLIENT_MESSAGE_ID_TTL_SECONDS = 2 * 24 * 60 * 60;
function clientIdKey(group: string, memberId: string, clientMessageId: string): string {
  return `white-glove:trip-group:${group}:cmid:${createHash("sha256").update(`${memberId}\n${clientMessageId}`).digest("hex").slice(0, 32)}`;
}

/** Was this client message id already sent by this member? Then where. */
export async function findClientMessage(group: string, memberId: string, clientMessageId: string): Promise<{ id: string; channel: TripChatChannel } | null> {
  const raw = await command<string | null>(["GET", clientIdKey(group, memberId, clientMessageId)]);
  if (!raw) return null;
  try { return JSON.parse(raw) as { id: string; channel: TripChatChannel }; } catch { return null; }
}

/**
 * Post one message. With a clientMessageId the claim and the post are one
 * atomic step in Redis, so two copies of the same send racing each other
 * still post once: the second sees the first's claim and gets the
 * conversation back with duplicate: true and the existing message's id.
 */
export async function sendTripGroupMessage(
  member: TripGroupMember, content: TripGroupContent, channel: TripChatChannel = "general", clientMessageId?: string,
): Promise<{ messages: TripGroupMessage[]; message: TripGroupMessage; duplicate: boolean; channel: TripChatChannel }> {
  const message: TripGroupMessage = {
    id: randomUUID(), memberId: member.id, name: member.name, text: content.text, at: new Date().toISOString(), channel,
    ...(content.kind ? { kind: content.kind } : {}),
    ...(content.mediaId ? { mediaId: content.mediaId } : {}),
    ...(content.durationMs ? { durationMs: content.durationMs } : {}),
    ...(content.name ? { fileName: content.name } : {}),
    ...(typeof content.bytes === "number" ? { bytes: content.bytes } : {}),
    ...(content.contentType ? { contentType: content.contentType } : {}),
    ...(typeof content.lat === "number" ? { lat: content.lat } : {}),
    ...(typeof content.lng === "number" ? { lng: content.lng } : {}),
    ...(content.phone ? { phone: content.phone } : {}),
    ...(content.pollId ? { pollId: content.pollId } : {}),
    ...(content.question ? { question: content.question } : {}),
    ...(typeof content.multiple === "boolean" ? { multiple: content.multiple } : {}),
    ...(content.options ? { options: content.options } : {}),
    ...(typeof content.closed === "boolean" ? { closed: content.closed } : {}),
    ...(content.itemRef ? { itemRef: content.itemRef } : {}),
  };
  if (!clientMessageId) {
    const rows = await command<string[]>(["EVAL",
      "redis.call('RPUSH',KEYS[1],ARGV[1]); redis.call('LTRIM',KEYS[1],-500,-1); return redis.call('LRANGE',KEYS[1],-60,-1)",
      1, conversationKey(member.group, channel), JSON.stringify(message),
    ]);
    return { messages: messages(rows, channel), message, duplicate: false, channel };
  }
  const result = await command<[number, string]>(["EVAL",
    "local prev=redis.call('GET',KEYS[2]); if prev then return {0,prev} end; redis.call('SET',KEYS[2],ARGV[2],'EX',tonumber(ARGV[3])); redis.call('RPUSH',KEYS[1],ARGV[1]); redis.call('LTRIM',KEYS[1],-500,-1); return {1,''}",
    2, conversationKey(member.group, channel), clientIdKey(member.group, member.id, clientMessageId),
    JSON.stringify(message), JSON.stringify({ id: message.id, channel }), CLIENT_MESSAGE_ID_TTL_SECONDS,
  ]);
  if (result[0] === 1) return { messages: await readTripGroup(member.group, channel), message, duplicate: false, channel };
  let prior: { id: string; channel: TripChatChannel } = { id: "", channel };
  try { prior = JSON.parse(result[1]) as typeof prior; } catch { /* keep the requested channel */ }
  const list = await readTripGroup(member.group, prior.channel);
  return { messages: list, message: list.find((m) => m.id === prior.id) ?? message, duplicate: true, channel: prior.channel };
}

/** How many messages (and of those, photos or voice notes) one member has on one trip. */
export async function countMemberMessages(group: string, memberId: string): Promise<{ messages: number; media: number }> {
  const channels = await readTripChannels(group);
  let messages = 0; let media = 0;
  for (const { id } of channels) {
    const out = await command<[number, number]>(["EVAL",
      "local n=0; local m=0; for _, row in ipairs(redis.call('LRANGE',KEYS[1],0,-1)) do local ok, x = pcall(cjson.decode,row); if ok and x.memberId==ARGV[1] then n=n+1; if x.mediaId then m=m+1 end end end; return {n,m}",
      1, conversationKey(group, id as TripChatChannel), memberId,
    ]);
    messages += Number(out?.[0] ?? 0); media += Number(out?.[1] ?? 0);
  }
  return { messages, media };
}

/**
 * Remove every message one member sent, in every channel of one trip — for
 * POST /api/account/delete-data. Returns the media ids those messages held,
 * so the caller can delete the files too.
 */
export async function deleteMemberMessages(group: string, memberId: string): Promise<{ removed: number; mediaIds: string[] }> {
  const channels = await readTripChannels(group);
  let removed = 0;
  const mediaIds: string[] = [];
  for (const { id } of channels) {
    const out = await command<[number, string[]]>(["EVAL",
      "local n=0; local ids={}; for _, row in ipairs(redis.call('LRANGE',KEYS[1],0,-1)) do local ok, m = pcall(cjson.decode,row); if ok and m.memberId==ARGV[1] then redis.call('LREM',KEYS[1],0,row); n=n+1; if m.mediaId then table.insert(ids,m.mediaId) end end end; return {n,ids}",
      1, conversationKey(group, id as TripChatChannel), memberId,
    ]);
    removed += Number(out?.[0] ?? 0);
    for (const mid of out?.[1] ?? []) if (typeof mid === "string") mediaIds.push(mid);
  }
  return { removed, mediaIds };
}

/* ---- channels a trip's travellers add themselves ---- */
// A hash of id → {label, createdBy, at}, beside the trip's conversations.
function channelsKey(group: string): string {
  return `white-glove:trip-group:${group}:channels`;
}
type StoredChannel = { label: string; createdBy: string; at: string };
function parseChannels(flat: string[] | null): TripChatChannelInfo[] {
  const list: (TripChatChannelInfo & { at: string })[] = [];
  for (let i = 0; flat && i + 1 < flat.length; i += 2) {
    try { const row = JSON.parse(flat[i + 1]) as StoredChannel; list.push({ id: flat[i], label: row.label, createdBy: row.createdBy, at: row.at }); } catch { /* skip a damaged row */ }
  }
  return list.sort((a, b) => a.at.localeCompare(b.at)).map(({ id, label, createdBy }) => ({ id, label, createdBy }));
}
export async function readTripChannels(group: string, layout: "general" | "legacy" = "legacy"): Promise<TripChatChannelInfo[]> {
  const custom = parseChannels(await command<string[] | null>(["HGETALL", channelsKey(group)]));
  const defaults = layout === "general" ? TRIP_CHAT_CHANNELS.filter((channel) => channel.id === "general") : TRIP_CHAT_CHANNELS;
  return [...defaults.map(({ id, label }) => ({ id, label })), ...custom];
}
/** True for the four defaults; for anything else, only when this trip really has it. */
export async function tripHasChannel(group: string, channel: TripChatChannel): Promise<boolean> {
  if (isDefaultChannel(channel)) return true;
  return (await command<number>(["HEXISTS", channelsKey(group), channel])) === 1;
}
export async function createTripChannel(member: TripGroupMember, label: string, layout: "general" | "legacy" = "legacy"): Promise<{ channels: TripChatChannelInfo[] } | { error: string }> {
  const existing = await readTripChannels(member.group, layout);
  if (layout === "general" && existing.filter((channel) => channel.id !== "general").length >= 5) return { error: "This trip already has 5 channels. Remove one before adding another." };
  if (existing.some(channel => channel.label.toLowerCase() === label.toLowerCase())) return { error: "This trip already has a channel with that name." };
  if (existing.filter(channel => channel.createdBy === member.id).length >= MAX_TRAVELER_CUSTOM_CHANNELS) {
    return { error: `You can add up to ${MAX_TRAVELER_CUSTOM_CHANNELS} channels of your own.` };
  }
  const id = `c${randomBytes(5).toString("hex")}`;
  const row: StoredChannel = { label, createdBy: member.id, at: new Date().toISOString() };
  // The cap is checked inside Redis, so two people adding at once cannot pass it.
  const added = await command<number>(["EVAL",
    "if redis.call('HLEN',KEYS[1]) >= tonumber(ARGV[3]) then return 0 end; return redis.call('HSETNX',KEYS[1],ARGV[1],ARGV[2])",
    1, channelsKey(member.group), id, JSON.stringify(row), MAX_CUSTOM_CHANNELS,
  ]);
  if (added !== 1) return { error: `A trip can have up to ${MAX_CUSTOM_CHANNELS} channels of its own.` };
  return { channels: await readTripChannels(member.group, layout) };
}
/** Rename a custom channel (creator or trip organizer only). Default channels cannot be renamed. */
export async function renameTripChannel(
  member: TripGroupMember,
  channel: string,
  label: string,
  isOrganizer = false,
): Promise<{ channels: TripChatChannelInfo[] } | { error: string; status: number }> {
  if (isDefaultChannel(channel)) return { error: "The four standard channels cannot be renamed.", status: 400 };
  const existing = await readTripChannels(member.group);
  const current = existing.find((item) => item.id === channel);
  if (!current) return { error: "That channel was not found.", status: 404 };
  if (existing.some((item) => item.id !== channel && item.label.toLowerCase() === label.toLowerCase())) {
    return { error: "This trip already has a channel with that name.", status: 409 };
  }
  const updated = await command<number>([
    "EVAL",
    "local row=redis.call('HGET',KEYS[1],ARGV[1]); if not row then return 0 end; local d=cjson.decode(row); if false then return -1 end; d.label=ARGV[3]; redis.call('HSET',KEYS[1],ARGV[1],cjson.encode(d)); return 1",
    1,
    channelsKey(member.group),
    channel,
    member.id,
    label,
    isOrganizer ? "1" : "0",
  ]);
  if (updated === 0) return { error: "That channel was not found.", status: 404 };
  if (updated === -1) return { error: "Only the person who added this channel or the trip organizer can rename it.", status: 403 };
  return { channels: await readTripChannels(member.group) };
}

/** Only the traveler who added a channel removes it, and its messages go with it. */
export async function removeTripChannel(member: TripGroupMember, channel: string, isOwner = false): Promise<{ channels: TripChatChannelInfo[] } | { error: string }> {
  if (isDefaultChannel(channel)) return { error: "The standard channels stay on every trip." };
  const removed = await command<number>(["EVAL",
    "local row=redis.call('HGET',KEYS[1],ARGV[1]); if not row then return 0 end; if cjson.decode(row).createdBy~=ARGV[2] and ARGV[3]~='1' then return -1 end; redis.call('HDEL',KEYS[1],ARGV[1]); return 1",
    1, channelsKey(member.group), channel, member.id, isOwner ? "1" : "0",
  ]);
  if (removed === -1) return { error: "Only the person who added this channel or the trip owner can remove it." };
  if (removed === 1) {
    const moving = await command<string[]>(["LRANGE", conversationKey(member.group, channel), 0, -1]);
    if (Array.isArray(moving) && moving.length) {
      await command(["RPUSH", conversationKey(member.group, "general"), ...moving]);
    }
    await command(["DEL", conversationKey(member.group, channel)]);
  }
  return { channels: await readTripChannels(member.group) };
}

const REPORTS = "white-glove:family-chat-reports";
export type FamilyChatReport = {
  id: string;
  group: string;
  channel: TripChatChannel;
  message: TripGroupMessage;
  kind: "message" | "traveler";
  at: string;
};

export async function reportFamilyChat(group: string, channel: TripChatChannel, reporter: string, messageId: string, kind: FamilyChatReport["kind"]): Promise<boolean> {
  const message = (await readTripGroup(group, channel)).find((item) => item.id === messageId);
  if (!message || message.memberId === reporter) return false;
  // A report stores the selected message for review, even if it rolls out of chat history.
  const id = randomUUID();
  const report: FamilyChatReport = { id, group, channel, message, kind, at: new Date().toISOString() };
  await command(["EVAL", "redis.call('LPUSH',KEYS[1],ARGV[1]); redis.call('LTRIM',KEYS[1],0,99); return 1", 1, REPORTS, JSON.stringify(report)]);
  return true;
}

export async function readFamilyChatReports(): Promise<FamilyChatReport[]> {
  const rows = await command<string[]>(["LRANGE", REPORTS, 0, 99]);
  return rows.map((row) => JSON.parse(row) as FamilyChatReport);
}

export async function resolveFamilyChatReport(id: string, remove: boolean): Promise<void> {
  const rows = await command<string[]>(["LRANGE", REPORTS, 0, 99]);
  const raw = rows.find((row) => (JSON.parse(row) as FamilyChatReport).id === id);
  if (!raw) return;
  const report = JSON.parse(raw) as FamilyChatReport;
  await command(["EVAL", `
    if ARGV[2] == 'yes' then
      for _, row in ipairs(redis.call('LRANGE', KEYS[2], 0, -1)) do
        if cjson.decode(row).id == ARGV[3] then redis.call('LREM', KEYS[2], 1, row); break end
      end
    end
    return redis.call('LREM', KEYS[1], 1, ARGV[1])
  `, 2, REPORTS, conversationKey(report.group, report.channel), raw, remove ? "yes" : "no", report.message.id]);
}

export async function voteTripPoll(group: string, channel: TripChatChannel, pollId: string, option: number, voter: { id: string; name: string }): Promise<TripGroupMessage | null> {
  const key = conversationKey(group, channel);
  const rows = await command<string[]>(["LRANGE", key, 0, -1]);
  if (!Array.isArray(rows)) return null;
  for (let i = 0; i < rows.length; i += 1) {
    let message: TripGroupMessage;
    try { message = JSON.parse(rows[i]) as TripGroupMessage; } catch { continue; }
    if (message.kind !== "poll" || message.pollId !== pollId || !message.options) continue;
    if (!Number.isInteger(option) || option < 0 || option >= message.options.length) return null;
    const options = message.options.map((entry) => ({ ...entry, voters: [...(entry.voters ?? [])] }));
    const already = options[option].voters.some((person) => person.id === voter.id);
    if (already) {
      options[option].voters = options[option].voters.filter((person) => person.id !== voter.id);
    } else {
      if (!message.multiple) {
        for (const entry of options) entry.voters = entry.voters.filter((person) => person.id !== voter.id);
      }
      options[option].voters.push(voter);
    }
    for (const entry of options) entry.votes = entry.voters.length;
    const next = { ...message, options };
    await command(["LSET", key, i, JSON.stringify(next)]);
    return next;
  }
  return null;
}

const readKey = (group: string, memberId: string) => `white-glove:trip-group:${group}:read:${memberId}`;
const pinKey = (group: string, channel: string) => `white-glove:trip-group:${group}:pins:${channel}`;

export async function markChannelRead(group: string, memberId: string, channel: string, messageId: string): Promise<void> {
  if (!messageId) return;
  await command(["HSET", readKey(group, memberId), channel, messageId]);
}

export async function unreadCounts(group: string, memberId: string, channels: string[]): Promise<Array<{ channel: string; count: number }>> {
  const reads = await command<Record<string, string> | string[] | null>(["HGETALL", readKey(group, memberId)]);
  const map: Record<string, string> = {};
  if (Array.isArray(reads)) {
    for (let i = 0; i < reads.length; i += 2) map[String(reads[i])] = String(reads[i + 1] ?? "");
  } else if (reads && typeof reads === "object") Object.assign(map, reads);
  const out: Array<{ channel: string; count: number }> = [];
  for (const channel of channels) {
    const rows = await readTripGroup(group, channel);
    const last = map[channel];
    const index = last ? rows.findIndex((message) => message.id === last) : -1;
    const count = rows.slice(index + 1).filter((message) => message.memberId !== memberId).length;
    out.push({ channel, count });
  }
  return out;
}

export async function setMessagePin(group: string, channel: TripChatChannel, messageId: string, pinned: boolean): Promise<boolean> {
  const rows = await readTripGroup(group, channel);
  if (!rows.some((message) => message.id === messageId)) return false;
  if (pinned) await command(["SADD", pinKey(group, channel), messageId]);
  else await command(["SREM", pinKey(group, channel), messageId]);
  return true;
}

export async function pinnedMessageIds(group: string, channel: string): Promise<Set<string>> {
  const rows = await command<string[] | null>(["SMEMBERS", pinKey(group, channel)]);
  return new Set(Array.isArray(rows) ? rows : []);
}

export async function linkMessageItem(group: string, channel: TripChatChannel, messageId: string, linked: { kind: string; id: string; title: string }): Promise<TripGroupMessage | null> {
  const key = conversationKey(group, channel);
  const rows = await command<string[]>(["LRANGE", key, 0, -1]);
  if (!Array.isArray(rows)) return null;
  for (let i = 0; i < rows.length; i += 1) {
    try {
      const message = JSON.parse(rows[i]) as TripGroupMessage;
      if (message.id !== messageId) continue;
      const next = { ...message, linkedItem: linked };
      await command(["LSET", key, i, JSON.stringify(next)]);
      return next;
    } catch { /* skip */ }
  }
  return null;
}
