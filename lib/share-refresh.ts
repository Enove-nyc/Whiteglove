/**
 * Remember which signed-out share variants have been stored, and rebuild them
 * when the trip is saved, so the first view after an edit is a hit.
 */
import { redisPipeline } from "./account-core";

export const SHARE_REFRESH_HEADER = "x-wg-share-refresh";

export type ShareVariant = {
  url: string;
  userAgent: string;
  acceptLanguage: string;
  cookie: string;
};

function indexKey(shareId: string): string {
  return "white-glove:fresh-html-share-variants:" + shareId;
}

function langCookieOnly(cookie: string | null): string {
  const kept: string[] = [];
  for (const part of (cookie ?? "").split(";")) {
    const name = part.split("=")[0]?.trim().toLowerCase() ?? "";
    if (name === "wg_lang" || name === "wg-lang" || name === "next_locale" || name === "lang") kept.push(part.trim());
  }
  return kept.join("; ");
}

export async function rememberShareVariant(shareId: string, request: Request): Promise<void> {
  const variant: ShareVariant = {
    url: request.url,
    userAgent: request.headers.get("user-agent") ?? "",
    acceptLanguage: request.headers.get("accept-language") ?? "",
    cookie: langCookieOnly(request.headers.get("cookie")),
  };
  const key = indexKey(shareId);
  const rows = await redisPipeline<string | null>([["GET", key]]);
  let list: ShareVariant[] = [];
  if (typeof rows?.[0] === "string" && rows[0]) {
    try { list = JSON.parse(rows[0]) as ShareVariant[]; } catch { list = []; }
  }
  if (!Array.isArray(list)) list = [];
  const stamp = JSON.stringify(variant);
  if (list.some((item) => JSON.stringify(item) === stamp)) return;
  list.push(variant);
  if (list.length > 12) list = list.slice(-12);
  await redisPipeline([["SET", key, JSON.stringify(list)]]);
}

export async function refreshShareCopies(shareId: string): Promise<void> {
  const env = (globalThis as { __wgiWorkerEnv?: { WORKER_SELF_REFERENCE?: { fetch(input: string, init?: RequestInit): Promise<Response> } } }).__wgiWorkerEnv;
  const self = env?.WORKER_SELF_REFERENCE;
  if (!self || !shareId) return;
  const rows = await redisPipeline<string | null>([["GET", indexKey(shareId)]]);
  if (typeof rows?.[0] !== "string" || !rows[0]) return;
  let list: ShareVariant[] = [];
  try { list = JSON.parse(rows[0]) as ShareVariant[]; } catch { return; }
  if (!Array.isArray(list)) return;
  for (const variant of list.slice(0, 12)) {
    const headers = new Headers({ accept: "text/html", [SHARE_REFRESH_HEADER]: "1" });
    if (variant.userAgent) headers.set("user-agent", variant.userAgent);
    if (variant.acceptLanguage) headers.set("accept-language", variant.acceptLanguage);
    if (variant.cookie) headers.set("cookie", variant.cookie);
    try {
      await self.fetch(variant.url, { method: "GET", headers });
    } catch {
      /* the next view renders if this copy was not rebuilt */
    }
  }
}
