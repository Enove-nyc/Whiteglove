// Small media store for admin-uploaded advertisement images, email pictures
// and profile photos, served back to visitors through /api/media.
//
// ON DISK FIRST, REDIS AS THE FALLBACK. These files lived base64-encoded
// inside Upstash Redis, which has a small storage tier and a per-request cap
// — a handful of photographs filled it, and that limit is what forced the
// hosting move. With a persistent disk attached (Railway volume at /data),
// files are written to MEDIA_DIR instead and Redis goes back to what it is
// good at: small fast values.
//
// NOTHING ALREADY UPLOADED IS LOST. A read that misses the disk falls back
// to Redis, and on a hit it moves the file to disk and deletes the Redis
// copy — so every image that is ever served migrates itself, and the Redis
// space frees up as it happens. sweepMediaToDisk() does the same for files
// nobody has asked for yet, in one pass, from the admin's own maintenance
// button.
//
// WITHOUT THE DISK (local dev, or any host with no volume), everything
// behaves exactly as it always did: Redis holds the files, the old cap
// applies, and no code path touches the filesystem.

import { randomBytes } from "node:crypto";
import { mkdirSync, existsSync } from "node:fs";
import { readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";

const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"]);

// The Redis cap: a single base64 value must stay within Upstash's request
// limit. The disk has no such constraint — see effectiveMediaLimit().
export const MAX_MEDIA_BYTES = 900 * 1024;

/** The disk cap — roomier, but still a cap: this store is for adverts and
 * portraits, not video. */
export const MAX_DISK_MEDIA_BYTES = 2 * 1024 * 1024;

/**
 * The cap for a chat video — a short clip, not a film. Deliberately its own
 * number rather than a multiple of MAX_DISK_MEDIA_BYTES: that constant is
 * "how big a picture may be", and conflating the two would mean a change meant
 * for portraits quietly resizing what a client's phone may upload.
 *
 * VIDEO REQUIRES THE DISK. It is stored the same way as everything else here —
 * base64 in a JSON file — and at this size that only belongs on a real
 * filesystem; Redis's own per-value ceiling (see MAX_MEDIA_BYTES) is far below
 * it. videoUploadsAvailable() is the gate a caller checks before accepting one.
 */
export const MAX_CHAT_VIDEO_BYTES = 15 * 1024 * 1024;

/**
 * The cap for a voice note — a few minutes of speech, not a podcast. Smaller
 * than a video because there is no picture in it, but still well past the
 * Redis ceiling, so it needs the same disk gate.
 */
export const MAX_CHAT_AUDIO_BYTES = 8 * 1024 * 1024;

/**
 * The cap for a PDF document shared in a chat — a booking confirmation, a
 * ticket, an itinerary a client actually needs to keep. A document is not a
 * picture: a multi-page ticket with a boarding pass on it runs well past the
 * old 2 MB portrait cap, which is why real documents were bouncing. Given its
 * own number, roomier than a portrait but below a video, and only honoured
 * where the disk is (see docUploadLimit()) — on a Redis-only host a document
 * stays within the small per-value ceiling like any other picture.
 */
export const MAX_CHAT_DOC_BYTES = 15 * 1024 * 1024;

/** What a chat PDF may weigh, wherever the store is today: the roomier disk
 *  cap when the volume is mounted, the small Redis cap when it is not. */
export function docUploadLimit(): number {
  return diskMediaActive() ? MAX_CHAT_DOC_BYTES : MAX_MEDIA_BYTES;
}

export function videoUploadsAvailable(): boolean {
  return diskMediaActive();
}

/**
 * Voice notes need a store with no small per-value ceiling: the disk, or the
 * R2 bucket on Cloudflare (stored there as raw bytes — see putChatMedia). Until
 * 2.0.3 this was the disk only, which refused every voice note on Cloudflare,
 * where there is no disk. Video stays disk-only: a 15 MB clip is too heavy to
 * decode inside a Worker's CPU budget.
 */
export function audioUploadsAvailable(): boolean {
  return diskMediaActive() || r2Active();
}

export function isAllowedMediaType(type: string) {
  return ALLOWED_TYPES.has(type);
}

/**
 * Ids are minted by putMedia as `m-<timestamp>-<random>`. Checked on every
 * read BEFORE the id goes anywhere near a filesystem path — an id is also a
 * URL parameter, and "../" must never become part of a path.
 */
const MEDIA_ID = /^m-[a-z0-9]+-[a-z0-9]+$/i;

function mediaDir(): string | null {
  const dir = process.env.MEDIA_DIR?.trim() || "/data/media";
  // The default only activates where the volume actually exists — on a host
  // without /data (Vercel, local dev) this quietly stays on Redis.
  const parent = join(dir, "..");
  if (!existsSync(parent)) return null;
  try {
    mkdirSync(dir, { recursive: true });
    return dir;
  } catch {
    return null;
  }
}

export function diskMediaActive(): boolean {
  return mediaDir() !== null;
}

/* ---- The host's object store: Netlify Blobs or Cloudflare R2 -------------
 *
 * A SERVERLESS HOST HAS NO DISK. The site moved off Railway, whose /data
 * volume held every uploaded file (AGENTS.md, 18 November 2026). The host's
 * own object store takes that place: the same { contentType, data } record,
 * under the same id. On Netlify that is Netlify Blobs (a store named "media"),
 * detected from the environment Netlify gives a running function. On
 * Cloudflare it is the R2 bucket bound as MEDIA, chosen with MEDIA_STORE=r2.
 * Anywhere else this is simply off and the disk and Redis behave as before.
 */
type ObjectStore = {
  get(id: string): Promise<StoredMedia | null>;
  put(id: string, media: StoredMedia): Promise<void>;
  /** Ids after `after`, in order, at most `limit` of them. */
  list(after: string, limit: number): Promise<string[]>;
};

type R2Like = {
  get(key: string): Promise<{
    json<T>(): Promise<T>;
    arrayBuffer(): Promise<ArrayBuffer>;
    customMetadata?: Record<string, string>;
  } | null>;
  put(
    key: string,
    value: string | ArrayBuffer | Uint8Array | ReadableStream,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ): Promise<unknown>;
  delete?(key: string): Promise<void>;
  list(options: { startAfter?: string; limit?: number }): Promise<{ objects: Array<{ key: string }> }>;
};

async function r2Bucket(): Promise<R2Like | null> {
  if (!r2Active()) return null;
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (getCloudflareContext().env as unknown as { MEDIA?: R2Like }).MEDIA ?? null;
  } catch {
    return null;
  }
}

function r2Active(): boolean {
  return process.env.MEDIA_STORE === "r2";
}

function netlifyBlobsActive(): boolean {
  return Boolean(
    process.env.MEDIA_STORE === "netlify-blobs" ||
      process.env.NETLIFY_BLOBS_CONTEXT ||
      (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext,
  );
}

/** Whether uploaded files live in the host's object store (Netlify Blobs or R2). */
export function blobMediaActive(): boolean {
  return r2Active() || netlifyBlobsActive();
}

async function objectStore(): Promise<ObjectStore | null> {
  try {
    if (r2Active()) {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      const bucket = (getCloudflareContext().env as unknown as { MEDIA?: R2Like }).MEDIA;
      if (!bucket) return null;
      return {
        async get(id) {
          const object = await bucket.get(id);
          return object ? await object.json<StoredMedia>() : null;
        },
        async put(id, media) {
          await bucket.put(id, JSON.stringify(media), { httpMetadata: { contentType: "application/json" } });
        },
        async list(after, limit) {
          const page = await bucket.list({ startAfter: after || undefined, limit });
          return page.objects.map((object) => object.key);
        },
      };
    }
    if (netlifyBlobsActive()) {
      const { getStore } = await import("@netlify/blobs");
      const store = getStore({ name: "media", consistency: "strong" });
      return {
        async get(id) {
          return (await store.get(id, { type: "json" })) as StoredMedia | null;
        },
        async put(id, media) {
          await store.setJSON(id, media);
        },
        async list(after, limit) {
          const { blobs } = await store.list();
          return blobs
            .map((blob) => blob.key)
            .filter((key) => key > after)
            .sort()
            .slice(0, limit);
        },
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function blobRead(id: string): Promise<StoredMedia | null> {
  const store = await objectStore();
  if (!store) return null;
  try {
    const parsed = await store.get(id);
    return parsed?.data ? parsed : null;
  } catch {
    return null;
  }
}

async function blobWrite(id: string, media: StoredMedia): Promise<boolean> {
  const store = await objectStore();
  if (!store) return false;
  try {
    await store.put(id, media);
    return true;
  } catch {
    return false;
  }
}

/** Whether a file is already in the host's object store — for the one-off copy between hosts. */
export async function mediaInBlobs(id: string): Promise<boolean> {
  if (!MEDIA_ID.test(id)) return false;
  return (await blobRead(id)) !== null;
}

/** Put one file copied from an old host into this host's object store. */
export async function putMediaInBlobs(id: string, media: StoredMedia): Promise<boolean> {
  if (!MEDIA_ID.test(id)) return false;
  return blobWrite(id, media);
}

/** What the upload routes should enforce, wherever the store is today. */
export function effectiveMediaLimit(): number {
  return blobMediaActive() || diskMediaActive() ? MAX_DISK_MEDIA_BYTES : MAX_MEDIA_BYTES;
}

const mediaKey = (id: string) => `white-glove:media:${id}`;

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

export function mediaStoreAvailable() {
  return blobMediaActive() || diskMediaActive() || Boolean(redisConfig());
}

/**
 * Who may read a chat file. A file with a scope is private to that
 * conversation: /api/media serves it only to a member (see
 * lib/chat-media-access.ts) and never lets a cache keep it. A file with no
 * scope — an advert, an email picture, a profile photo, and every chat file
 * stored before 2.0.3 — stays public by its unguessable id, as before.
 */
export type MediaScope =
  | { kind: "trip-group"; group: string }
  | { kind: "companion"; chatKey: string }
  /** A contact-support photo: never served by GET /api/media, only the admin screen. */
  | { kind: "support" };

export type StoredMedia = { contentType: string; data: string; scope?: MediaScope };

/** A file ready to serve: raw bytes, whatever form it was stored in. */
export type MediaFile = { contentType: string; bytes: Uint8Array; scope?: MediaScope };

function readScope(value: unknown): MediaScope | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (v.kind === "trip-group" && typeof v.group === "string" && v.group) return { kind: "trip-group", group: v.group };
  if (v.kind === "companion" && typeof v.chatKey === "string" && v.chatKey) return { kind: "companion", chatKey: v.chatKey };
  if (v.kind === "support") return { kind: "support" };
  return undefined;
}

function mintMediaId(): string {
  return `m-${Date.now()}-${randomBytes(16).toString("hex")}`;
}

async function redisCommand(path: string, body?: string): Promise<Response | null> {
  const config = redisConfig();
  if (!config) return null;
  try {
    return await fetch(`${config.url}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${config.token}` },
      body,
      cache: "no-store",
    });
  } catch {
    return null;
  }
}

async function redisGet(key: string): Promise<string | undefined> {
  const res = await redisCommand(`get/${encodeURIComponent(key)}`);
  if (!res?.ok) return undefined;
  return ((await res.json()) as { result?: string }).result;
}

/* ---- disk ---------------------------------------------------------------- */

function fileFor(dir: string, id: string): string {
  return join(dir, `${id}.json`);
}

async function diskRead(id: string): Promise<StoredMedia | null> {
  const dir = mediaDir();
  if (!dir) return null;
  try {
    const parsed = JSON.parse(await readFile(fileFor(dir, id), "utf8")) as StoredMedia;
    return parsed?.data ? parsed : null;
  } catch {
    return null;
  }
}

async function diskWrite(id: string, media: StoredMedia): Promise<boolean> {
  const dir = mediaDir();
  if (!dir) return false;
  try {
    // Write-then-rename, so a crash mid-write can never leave a half file
    // where a whole one is expected.
    const tmp = fileFor(dir, id) + ".tmp";
    await writeFile(tmp, JSON.stringify(media), "utf8");
    await rename(tmp, fileFor(dir, id));
    return true;
  } catch {
    return false;
  }
}

/* ---- the store ----------------------------------------------------------- */

/** Store a file and return its id, or null on failure. Unguessable by
 * construction (128 bits from the platform CSPRNG) rather than merely
 * unlisted — this store now also holds private advisor↔client chat photos,
 * videos and voice notes served back with no session check (see
 * app/api/media/route.ts), so the id itself is the only thing standing
 * between a guess and someone else's picture. */
export async function putMedia(contentType: string, base64: string): Promise<string | null> {
  const id = mintMediaId();
  if (await blobWrite(id, { contentType, data: base64 })) return id;
  if (await diskWrite(id, { contentType, data: base64 })) return id;
  const res = await redisCommand(`set/${encodeURIComponent(mediaKey(id))}`, JSON.stringify({ contentType, data: base64 } satisfies StoredMedia));
  return res?.ok ? id : null;
}

export async function getMedia(id: string): Promise<StoredMedia | null> {
  if (!MEDIA_ID.test(id)) return null;

  const inBlobs = await blobRead(id);
  if (inBlobs) return inBlobs;

  const onDisk = await diskRead(id);
  if (onDisk) return onDisk;

  const raw = await redisGet(mediaKey(id));
  if (!raw) return null;
  let parsed: StoredMedia;
  try {
    parsed = JSON.parse(raw) as StoredMedia;
  } catch {
    return null;
  }
  if (!parsed?.data) return null;

  // Found only in Redis: move it home, then free the Redis space. The delete
  // only happens after the disk write succeeded, so the file always exists in
  // at least one place.
  if (await diskWrite(id, parsed)) {
    await redisCommand(`del/${encodeURIComponent(mediaKey(id))}`);
  }
  return parsed;
}

/**
 * Store one chat file, private to its conversation. On R2 the bytes go in as
 * they are, with the type and scope in the object's own metadata — no base64
 * JSON to build now or parse on every read, which is what keeps an 8 MB voice
 * note inside a Worker's CPU budget. Elsewhere (disk, Redis) it is the same
 * { contentType, data } record as every other file, plus the scope.
 */
export async function putChatMedia(contentType: string, bytes: Uint8Array, scope: MediaScope): Promise<string | null> {
  const id = mintMediaId();
  const bucket = await r2Bucket();
  if (bucket) {
    try {
      await bucket.put(id, bytes, {
        httpMetadata: { contentType },
        customMetadata: { format: "raw", contentType, scope: JSON.stringify(scope) },
      });
      return id;
    } catch {
      return null;
    }
  }
  const record: StoredMedia = { contentType, data: Buffer.from(bytes).toString("base64"), scope };
  if (await blobWrite(id, record)) return id;
  if (await diskWrite(id, record)) return id;
  const res = await redisCommand(`set/${encodeURIComponent(mediaKey(id))}`, JSON.stringify(record));
  return res?.ok ? id : null;
}

/**
 * Store a chat file straight from a request body, never buffered or decoded
 * where R2 is the store: the body is piped through a FixedLengthStream of the
 * declared Content-Length (so R2 knows the size, and a body longer or shorter
 * than declared fails the write) into the bucket. Elsewhere (local dev, the
 * disk, tests) the body is read with the same size check and stored as usual.
 */
export async function putChatMediaStream(
  contentType: string, body: ReadableStream<Uint8Array>, length: number, scope: MediaScope,
): Promise<string | null> {
  const id = mintMediaId();
  const bucket = await r2Bucket();
  const Fixed = (globalThis as { FixedLengthStream?: new (n: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream;
  if (bucket && Fixed) {
    try {
      const fixed = new Fixed(length);
      const piping = body.pipeTo(fixed.writable).catch(() => undefined);
      await bucket.put(id, fixed.readable, {
        httpMetadata: { contentType },
        customMetadata: { format: "raw", contentType, scope: JSON.stringify(scope) },
      });
      await piping;
      return id;
    } catch {
      return null;
    }
  }
  const bytes = new Uint8Array(await new Response(body).arrayBuffer());
  if (bytes.length !== length) return null;
  return putChatMedia(contentType, bytes, scope);
}

/** Any stored file as raw bytes plus its scope, or null when it is gone. */
export async function getMediaFile(id: string): Promise<MediaFile | null> {
  if (!MEDIA_ID.test(id)) return null;
  const bucket = await r2Bucket();
  if (bucket) {
    try {
      const object = await bucket.get(id);
      if (object?.customMetadata?.format === "raw") {
        let scope: MediaScope | undefined;
        try { scope = readScope(JSON.parse(object.customMetadata.scope ?? "null")); } catch { scope = undefined; }
        return {
          contentType: object.customMetadata.contentType || "application/octet-stream",
          bytes: new Uint8Array(await object.arrayBuffer()),
          scope,
        };
      }
      if (object) {
        const record = await object.json<StoredMedia>();
        if (record?.data) {
          return { contentType: record.contentType, bytes: new Uint8Array(Buffer.from(record.data, "base64")), scope: readScope(record.scope) };
        }
      }
    } catch {
      // Fall through to the record-shaped stores below.
    }
  }
  const media = await getMedia(id);
  if (!media) return null;
  return { contentType: media.contentType, bytes: new Uint8Array(Buffer.from(media.data, "base64")), scope: readScope(media.scope) };
}

/** Delete one file from every store it could be in (account deletion). */
export async function deleteMedia(id: string): Promise<void> {
  if (!MEDIA_ID.test(id)) return;
  const bucket = await r2Bucket();
  if (bucket?.delete) await bucket.delete(id).catch(() => undefined);
  if (netlifyBlobsActive()) {
    try {
      const { getStore } = await import("@netlify/blobs");
      await getStore({ name: "media", consistency: "strong" }).delete(id);
    } catch {
      // best effort
    }
  }
  await deleteMediaFromDisk(id);
  await redisCommand(`del/${encodeURIComponent(mediaKey(id))}`);
}

/**
 * Move every file still in Redis onto the disk, in one pass — the lazy
 * migration above only reaches images somebody asks for; this reaches the
 * rest. Safe to run any number of times; does nothing without the disk.
 * Returns how many files moved, or null when there was nothing to do it with.
 */
export async function sweepMediaToDisk(): Promise<number | null> {
  if (!diskMediaActive() || !redisConfig()) return null;
  let moved = 0;
  let cursor = "0";
  do {
    const res = await redisCommand(`scan/${cursor}/match/${encodeURIComponent("white-glove:media:*")}/count/50`);
    if (!res?.ok) break;
    const data = (await res.json()) as { result?: [string, string[]] };
    const [next, keys] = data.result ?? ["0", []];
    cursor = next;
    for (const key of keys) {
      const id = key.replace("white-glove:media:", "");
      if (!MEDIA_ID.test(id)) continue;
      const raw = await redisGet(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as StoredMedia;
        if (parsed?.data && (await diskWrite(id, parsed))) {
          await redisCommand(`del/${encodeURIComponent(key)}`);
          moved += 1;
        }
      } catch {
        // An unreadable value is left where it is rather than deleted.
      }
    }
  } while (cursor !== "0");
  return moved;
}

/** Test hook: delete one file from the disk store. */
export async function deleteMediaFromDisk(id: string): Promise<void> {
  const dir = mediaDir();
  if (!dir || !MEDIA_ID.test(id)) return;
  await unlink(fileFor(dir, id)).catch(() => undefined);
}

/**
 * The ids of every file on this host's disk, in order, a page at a time — so a
 * new host can copy them across (app/api/cron/media-list). Ids only: each file
 * is then fetched through /api/media, which already serves it by id.
 */
export async function listDiskMediaIds(after = "", limit = 200): Promise<string[]> {
  const dir = mediaDir();
  if (!dir) {
    // No disk: list the host's object store instead, so a later host can copy
    // from this one the same way this one copied from Railway.
    const store = await objectStore();
    if (!store) return [];
    const ids = await store.list(after, Math.max(1, Math.min(limit, 500))).catch(() => [] as string[]);
    return ids.filter((id) => MEDIA_ID.test(id));
  }
  const { readdir } = await import("node:fs/promises");
  const names = await readdir(dir).catch(() => [] as string[]);
  return names
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -5))
    .filter((id) => MEDIA_ID.test(id) && id > after)
    .sort()
    .slice(0, Math.max(1, Math.min(limit, 500)));
}
