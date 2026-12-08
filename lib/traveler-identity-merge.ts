/**
 * Merging duplicate chat identities — the organizer's tool.
 *
 * Before 30 Nov 2026 every browser that typed a name became a new chat
 * member (a random ID in a per-browser cookie), and those conversations were
 * stored under sha256(trip code) — a key the current chat no longer reads.
 * This finds every chat member on a trip (current and those old threads),
 * lets the organizer say "these are all Dina", and then:
 *   - rewrites authorship in the current thread (memberId := Dina's),
 *   - brings the old threads' messages back into the current thread,
 *   - retires duplicate roster participants (their codes and sign-ins end),
 *   - copies their account-less wallet files to the kept participant,
 * all logged, and undoable for 30 days. Never automatic: AGENTS.md says do
 * not merge identities by display name, so a person chooses every merge.
 *
 * The heavy lifting runs inside Redis (Lua + cjson), one script per channel,
 * so the Worker's 10 ms CPU budget only pays for a few JSON objects.
 */
import { getTripForIdentity } from "@/lib/account-store";
import { copyWalletOwner, deleteWalletKeys, memberWalletOwner } from "@/lib/account-wallet-store";
import { sha256Hex, randomHex } from "@/lib/identity-crypto";
import { ensureRoster, IK, rcmd, rpipe, revokeFamiliesOf, type TripMember } from "@/lib/traveler-identity";
import { TRIP_CHAT_CHANNELS } from "@/lib/trip-chat-channels";

export const UNDO_WINDOW_MS = 30 * 24 * 3600 * 1000;

function conversationKey(group: string, channel: string): string {
  // Must match lib/trip-group-store.ts conversationKey.
  return `white-glove:trip-group:${group}${channel === "general" ? "" : ":" + channel}`;
}
async function channelsOf(group: string): Promise<string[]> {
  const flat = await rcmd<string[]>(["HKEYS", `white-glove:trip-group:${group}:channels`]).catch(() => [] as string[]);
  return [...TRIP_CHAT_CHANNELS.map((c) => c.id as string), ...flat.filter((id) => /^c[a-f0-9]{10}$/.test(id))];
}
/** The pre-30-Nov thread keys: sha256 of every whole-trip token this trip has had. */
async function legacyGroups(ownerEmail: string, tripId: string, current: string): Promise<string[]> {
  const trip = await getTripForIdentity(ownerEmail, tripId);
  const tokens = [trip?.shareId, ...(trip?.revokedShareIds ?? [])].filter((t): t is string => Boolean(t));
  const groups = await Promise.all(tokens.map((t) => sha256Hex(t)));
  return [...new Set(groups)].filter((g) => g !== current);
}

const AGGREGATE = `
local out = {}
local index = {}
for k, key in ipairs(KEYS) do
  local rows = redis.call('LRANGE', key, 0, -1)
  for _, raw in ipairs(rows) do
    local ok, row = pcall(cjson.decode, raw)
    if ok and type(row) == 'table' and type(row.memberId) == 'string' and type(row.at) == 'string' then
      local e = index[row.memberId]
      if not e then
        e = { id = row.memberId, names = {}, count = 0, first = row.at, last = row.at, keys = {} }
        index[row.memberId] = e
        table.insert(out, e)
      end
      e.count = e.count + 1
      if type(row.name) == 'string' then e.names[row.name] = 1 end
      e.keys[tostring(k)] = 1
      if row.at < e.first then e.first = row.at end
      if row.at > e.last then e.last = row.at end
    end
  end
end
return cjson.encode(out)`;

export type DuplicateCandidate = {
  memberId: string; names: string[]; messages: number; first: string; last: string;
  source: "current" | "legacy" | "both"; onRoster: boolean; rosterName: string | null; rosterStatus: TripMember["status"] | null;
};

/** Every chat identity on the trip, flagging the ones that look like duplicates. */
export async function findDuplicates(ownerEmail: string, tripId: string): Promise<{ candidates: DuplicateCandidate[]; roster: { id: string; name: string; role: string }[] } | null> {
  const roster = await ensureRoster(ownerEmail, tripId);
  if (!roster) return null;
  const legacy = await legacyGroups(roster.ownerEmail, tripId, roster.group);
  const keys: string[] = []; const isLegacy: boolean[] = [];
  for (const group of [roster.group, ...legacy]) {
    for (const channel of await channelsOf(group)) { keys.push(conversationKey(group, channel)); isLegacy.push(group !== roster.group); }
  }
  const rows = JSON.parse(await rcmd<string>(["EVAL", AGGREGATE, keys.length, ...keys])) as { id: string; names: Record<string, number> | unknown[]; count: number; first: string; last: string; keys: Record<string, number> }[];
  const active = [...roster.members.values()].filter((m) => m.status === "active");
  const nameCount = new Map<string, number>();
  for (const m of active) nameCount.set(m.name.trim().toLowerCase(), (nameCount.get(m.name.trim().toLowerCase()) ?? 0) + 1);
  const candidates: DuplicateCandidate[] = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const member = roster.members.get(row.id);
    const where = Object.keys(row.keys ?? {}).map((k) => isLegacy[Number(k) - 1]);
    const source = where.every(Boolean) ? "legacy" : where.some(Boolean) ? "both" : "current";
    const names = Array.isArray(row.names) ? [] : Object.keys(row.names);
    const onRoster = Boolean(member && member.status === "active");
    const nameClash = member ? (nameCount.get(member.name.trim().toLowerCase()) ?? 0) > 1 : false;
    if (!onRoster || nameClash || source !== "current") {
      candidates.push({ memberId: row.id, names, messages: row.count, first: row.first, last: row.last, source, onRoster, rosterName: member?.name ?? null, rosterStatus: member?.status ?? null });
    }
  }
  // Roster participants with the same name who have not chatted yet.
  for (const m of active) {
    if ((nameCount.get(m.name.trim().toLowerCase()) ?? 0) > 1 && !candidates.some((c) => c.memberId === m.id)) {
      candidates.push({ memberId: m.id, names: [m.name], messages: 0, first: "", last: "", source: "current", onRoster: true, rosterName: m.name, rosterStatus: m.status });
    }
  }
  return { candidates, roster: active.map((m) => ({ id: m.id, name: m.name, role: m.role })) };
}

const MERGE = `
local from = cjson.decode(ARGV[1])
local into, mergeId = ARGV[2], ARGV[3]
local out, seen = {}, {}
local rewritten, imported = 0, 0
for _, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
  local row = cjson.decode(raw)
  seen[row.id] = true
  if from[row.memberId] then
    if type(row.merges) ~= 'table' then row.merges = {} end
    table.insert(row.merges, { id = mergeId, from = row.memberId })
    row.memberId = into
    rewritten = rewritten + 1
    raw = cjson.encode(row)
  end
  table.insert(out, { row.at or '', raw })
end
for k = 2, #KEYS do
  for _, raw in ipairs(redis.call('LRANGE', KEYS[k], 0, -1)) do
    local row = cjson.decode(raw)
    if from[row.memberId] and row.id and not seen[row.id] then
      seen[row.id] = true
      row.merges = { { id = mergeId, from = row.memberId, imported = true } }
      row.memberId = into
      imported = imported + 1
      table.insert(out, { row.at or '', cjson.encode(row) })
    end
  end
end
if rewritten + imported == 0 then return { 0, 0 } end
table.sort(out, function(a, b) return a[1] < b[1] end)
redis.call('DEL', KEYS[1])
for i = math.max(1, #out - 499), #out do redis.call('RPUSH', KEYS[1], out[i][2]) end
return { rewritten, imported }`;

const UNDO = `
local out = {}
local restored, removed, blocked = 0, 0, 0
for _, raw in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
  local keep = raw
  local row = cjson.decode(raw)
  if type(row.merges) == 'table' and #row.merges > 0 then
    local last = row.merges[#row.merges]
    if last.id == ARGV[1] then
      if last.imported then
        keep = nil
        removed = removed + 1
      else
        row.memberId = last.from
        table.remove(row.merges)
        if #row.merges == 0 then row.merges = nil end
        keep = cjson.encode(row)
        restored = restored + 1
      end
    else
      for _, m in ipairs(row.merges) do if m.id == ARGV[1] then blocked = blocked + 1 end end
    end
  end
  if keep then table.insert(out, keep) end
end
if restored + removed == 0 then return { 0, 0, blocked } end
redis.call('DEL', KEYS[1])
for _, r in ipairs(out) do redis.call('RPUSH', KEYS[1], r) end
return { restored, removed, blocked }`;

export type MergeLogEntry = {
  id: string; at: string; by: string; from: string[]; into: string;
  channels: { key: string; rewritten: number; imported: number }[];
  retired: TripMember[]; walletCopies: string[]; undoneAt?: string; undoBlocked?: number;
};

const ID_SHAPE = /^[a-f0-9-]{32,64}$/;

export async function mergeParticipants(ownerEmail: string, tripId: string, from: unknown, into: unknown, by: string):
  Promise<{ ok: true; entry: MergeLogEntry } | { ok: false; status: 400 | 404 | 409; error: string }> {
  if (!Array.isArray(from) || !from.length || from.length > 20 || !from.every((id) => typeof id === "string" && ID_SHAPE.test(id)) || typeof into !== "string" || !ID_SHAPE.test(into) || from.includes(into)) {
    return { ok: false, status: 400, error: "Choose who to keep and up to 20 duplicates to merge into them." };
  }
  const roster = await ensureRoster(ownerEmail, tripId);
  if (!roster) return { ok: false, status: 404, error: "That trip was not found." };
  const keep = roster.members.get(into);
  if (!keep || keep.status !== "active") return { ok: false, status: 409, error: "Keep someone who is on the trip now." };
  if (keep.role === "organizer" && from.some((id) => roster.members.get(id)?.role === "traveler")) {
    return { ok: false, status: 409, error: "A traveler on the list can't be merged into the organizer." };
  }
  const id = randomHex(8);
  const fromSet = Object.fromEntries((from as string[]).map((f) => [f, true]));
  const legacy = await legacyGroups(roster.ownerEmail, tripId, roster.group);
  const channels: MergeLogEntry["channels"] = [];
  const currentChannels = await channelsOf(roster.group);
  const allChannels = new Set(currentChannels);
  for (const g of legacy) for (const c of await channelsOf(g)) allChannels.add(c);
  for (const channel of allChannels) {
    const key = conversationKey(roster.group, channel);
    const sources = legacy.map((g) => conversationKey(g, channel));
    const [rewritten, imported] = await rcmd<[number, number]>(["EVAL", MERGE, 1 + sources.length, key, ...sources, JSON.stringify(fromSet), into, id]);
    if (rewritten || imported) channels.push({ key, rewritten, imported });
    if (imported && !currentChannels.includes(channel) && /^c[a-f0-9]{10}$/.test(channel)) {
      // Bring an old custom channel's name back with its messages.
      for (const g of legacy) {
        const label = await rcmd<string | null>(["HGET", `white-glove:trip-group:${g}:channels`, channel]);
        if (label) { await rcmd(["HSETNX", `white-glove:trip-group:${roster.group}:channels`, channel, label]); break; }
      }
    }
  }
  // Duplicate roster participants are retired: their codes and sign-ins end.
  const retired: TripMember[] = [];
  const now = new Date().toISOString();
  for (const fid of from as string[]) {
    const member = roster.members.get(fid);
    if (!member || member.status === "merged") continue;
    retired.push(member);
    const next: TripMember = { ...member, status: "merged", mergedInto: into, cv: member.cv + 1, updatedAt: now };
    const commands: (string | number)[][] = [["HSET", IK.members(roster.group), fid, JSON.stringify(next)]];
    if (member.codeHash) commands.push(["DEL", IK.code(member.codeHash)], ["SET", IK.codeOld(member.codeHash), JSON.stringify({ g: roster.group, m: fid, at: now }), "EX", 30 * 24 * 3600]);
    await rpipe(commands);
    await revokeFamiliesOf(roster.group, fid, "merged");
  }
  const walletCopies: string[] = [];
  for (const fid of from as string[]) {
    walletCopies.push(...await copyWalletOwner(memberWalletOwner(roster.group, fid), memberWalletOwner(roster.group, into)).catch(() => [] as string[]));
  }
  const entry: MergeLogEntry = { id, at: now, by, from: from as string[], into, channels, retired, walletCopies };
  await rpipe([["LPUSH", IK.merges(roster.group), JSON.stringify(entry)], ["LTRIM", IK.merges(roster.group), 0, 99]]);
  return { ok: true, entry };
}

export async function listMerges(ownerEmail: string, tripId: string): Promise<MergeLogEntry[]> {
  const roster = await ensureRoster(ownerEmail, tripId);
  if (!roster) return [];
  return (await rcmd<string[]>(["LRANGE", IK.merges(roster.group), 0, 99])).map((r) => JSON.parse(r) as MergeLogEntry);
}

export async function undoMerge(ownerEmail: string, tripId: string, mergeId: unknown, now = Date.now()):
  Promise<{ ok: true; restored: number; removed: number; blocked: number } | { ok: false; status: 400 | 404 | 410 | 409; error: string }> {
  if (typeof mergeId !== "string" || !/^[a-f0-9]{16}$/.test(mergeId)) return { ok: false, status: 400, error: "Which merge?" };
  const roster = await ensureRoster(ownerEmail, tripId);
  if (!roster) return { ok: false, status: 404, error: "That trip was not found." };
  const rows = await rcmd<string[]>(["LRANGE", IK.merges(roster.group), 0, 99]);
  const index = rows.findIndex((r) => (JSON.parse(r) as MergeLogEntry).id === mergeId);
  if (index < 0) return { ok: false, status: 404, error: "That merge was not found." };
  const entry = JSON.parse(rows[index]) as MergeLogEntry;
  if (entry.undoneAt) return { ok: false, status: 409, error: "That merge was already undone." };
  if (now - Date.parse(entry.at) > UNDO_WINDOW_MS) return { ok: false, status: 410, error: "Merges can be undone for 30 days." };
  let restored = 0, removed = 0, blocked = 0;
  for (const channel of entry.channels) {
    const [r, d, b] = await rcmd<[number, number, number]>(["EVAL", UNDO, 1, channel.key, entry.id]);
    restored += r; removed += d; blocked += b;
  }
  const at = new Date().toISOString();
  for (const member of entry.retired) {
    const commands: (string | number)[][] = [["HSET", IK.members(roster.group), member.id, JSON.stringify({ ...member, cv: member.cv + 2, updatedAt: at })]];
    if (member.codeHash && member.status === "active") commands.push(["SET", IK.code(member.codeHash), JSON.stringify({ g: roster.group, m: member.id })], ["DEL", IK.codeOld(member.codeHash)]);
    await rpipe(commands);
  }
  await deleteWalletKeys(entry.walletCopies).catch(() => undefined);
  await rcmd(["LSET", IK.merges(roster.group), index, JSON.stringify({ ...entry, undoneAt: at, undoBlocked: blocked })]);
  return { ok: true, restored, removed, blocked };
}
