/**
 * Contact-support messages (POST /api/support), from the app and the website.
 *
 * RETENTION: every message expires on its own after SUPPORT_RETENTION_DAYS
 * (Redis EX), its photo is deleted from R2 by the sweep below, and a person's
 * messages are deleted with POST /api/account/delete-data. No IP address is
 * stored; the rate limiter keeps only short-lived counters.
 */
import { createHash, randomUUID } from "node:crypto";
import { rcmd, rpipe } from "@/lib/traveler-identity";

export const SUPPORT_RETENTION_DAYS = 180;
const TTL = SUPPORT_RETENTION_DAYS * 24 * 60 * 60;
/** A retry from the phone's offline queue can come days later. */
const CMID_TTL = 30 * 24 * 60 * 60;
const INDEX_CAP = 1000;

export const SUPPORT_TYPES = ["broken", "idea", "opinion", "other"] as const;
export type SupportType = (typeof SUPPORT_TYPES)[number];
export type SupportDiagnostics = { appVersion: string; versionCode: number | null; deviceModel: string; osVersion: string };
export type SupportMessage = {
  id: string;
  at: string;
  type: SupportType;
  message: string;
  locale: "en" | "he" | "es";
  diagnostics: SupportDiagnostics | null;
  photoMediaId?: string;
  /** Website account or email sign-in, when known. */
  account?: string;
  /** App traveler (Bearer), when signed in. */
  traveler?: { group: string; participantId: string; name: string };
  via: "app" | "web";
};

const K = {
  msg: (id: string) => `white-glove:support:msg:${id}`,
  index: "white-glove:support:index",
  /** Photo ids by time, so the sweep can delete a photo after its message has expired. */
  photos: "white-glove:support:photos",
  cmid: (cmid: string) => `white-glove:support:cmid:${createHash("sha256").update(cmid).digest("hex").slice(0, 40)}`,
  account: (email: string) => `white-glove:support:by-account:${email}`,
  member: (group: string, participantId: string) => `white-glove:support:by-member:${group}:${participantId}`,
};

/** The id already stored for this clientMessageId, if any. */
export async function findSupportByClientId(cmid: string): Promise<string | null> {
  return (await rcmd<string | null>(["GET", K.cmid(cmid)])) || null;
}

/**
 * Save once per clientMessageId. Returns {id, duplicate}; on a lost race the
 * caller gets the winner's id and duplicate: true (and should drop its photo).
 */
export async function saveSupportMessage(cmid: string, input: Omit<SupportMessage, "id" | "at">): Promise<{ id: string; duplicate: boolean }> {
  const id = randomUUID();
  const claimed = await rcmd<string | null>(["SET", K.cmid(cmid), id, "NX", "EX", CMID_TTL]);
  if (claimed !== "OK") return { id: (await findSupportByClientId(cmid)) ?? id, duplicate: true };
  const record: SupportMessage = { id, at: new Date().toISOString(), ...input };
  const commands: (string | number)[][] = [
    ["SET", K.msg(id), JSON.stringify(record), "EX", TTL],
    ["ZADD", K.index, Date.now(), id],
    ["ZREMRANGEBYRANK", K.index, 0, -(INDEX_CAP + 1)],
  ];
  if (record.photoMediaId) commands.push(["ZADD", K.photos, Date.now(), record.photoMediaId]);
  if (record.account) commands.push(["SADD", K.account(record.account), id], ["EXPIRE", K.account(record.account), TTL]);
  if (record.traveler) {
    const key = K.member(record.traveler.group, record.traveler.participantId);
    commands.push(["SADD", key, id], ["EXPIRE", key, TTL]);
  }
  await rpipe(commands);
  return { id, duplicate: false };
}

/** Newest first, for the admin screen. Expired ones simply drop out. */
export async function listSupportMessages(limit = 50): Promise<SupportMessage[]> {
  const ids = await rcmd<string[]>(["ZREVRANGE", K.index, 0, Math.max(0, limit - 1)]);
  if (!ids.length) return [];
  const rows = await rcmd<(string | null)[]>(["MGET", ...ids.map(K.msg)]);
  return rows.flatMap((raw) => {
    if (!raw) return [];
    try { return [JSON.parse(raw) as SupportMessage]; } catch { return []; }
  });
}

export async function getSupportMessage(id: string): Promise<SupportMessage | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const raw = await rcmd<string | null>(["GET", K.msg(id)]);
  try { return raw ? (JSON.parse(raw) as SupportMessage) : null; } catch { return null; }
}

/** Index entries and photos past retention (the records themselves expire by EX). */
export async function sweepExpiredSupport(max = 20): Promise<string[]> {
  const cutoff = Date.now() - TTL * 1000;
  const [, photos] = await rpipe([
    ["ZREMRANGEBYSCORE", K.index, 0, cutoff],
    ["ZRANGEBYSCORE", K.photos, 0, cutoff, "LIMIT", 0, max],
  ]) as [number, string[]];
  if (photos.length) await rcmd(["ZREM", K.photos, ...photos]);
  return photos;
}

export async function forgetSupportIds(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await rpipe([["ZREM", K.index, ...ids], ...ids.map((id) => ["DEL", K.msg(id)])]);
}

/** Every message one person sent (account and/or app traveler), for data deletion. */
export async function supportIdsFor(who: { account?: string | null; group?: string; participantId?: string }): Promise<string[]> {
  const keys = [
    ...(who.account ? [K.account(who.account)] : []),
    ...(who.group && who.participantId ? [K.member(who.group, who.participantId)] : []),
  ];
  if (!keys.length) return [];
  const sets = await Promise.all(keys.map((key) => rcmd<string[]>(["SMEMBERS", key])));
  return [...new Set(sets.flat())];
}

/** Delete those messages (records, index entries and the person's sets). Returns the photo ids to delete. */
export async function deleteSupportMessages(who: { account?: string | null; group?: string; participantId?: string }): Promise<{ removed: number; photoIds: string[] }> {
  const ids = await supportIdsFor(who);
  if (!ids.length) return { removed: 0, photoIds: [] };
  const rows = await rcmd<(string | null)[]>(["MGET", ...ids.map(K.msg)]);
  const photoIds = rows.flatMap((raw) => {
    try { const m = raw ? (JSON.parse(raw) as SupportMessage) : null; return m?.photoMediaId ? [m.photoMediaId] : []; } catch { return []; }
  });
  await forgetSupportIds(ids);
  if (photoIds.length) await rcmd(["ZREM", K.photos, ...photoIds]);
  const sets = [
    ...(who.account ? [K.account(who.account)] : []),
    ...(who.group && who.participantId ? [K.member(who.group, who.participantId)] : []),
  ];
  await rpipe(sets.map((key) => ["DEL", key]));
  return { removed: rows.filter(Boolean).length, photoIds };
}
