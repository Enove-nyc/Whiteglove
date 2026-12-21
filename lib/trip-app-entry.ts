import { BRAND_HOSTS } from "./site-brand-core";

const CODE = /^[A-Za-z0-9_-]{1,128}$/;
const LINK_PATH = /^\/(i|t)\/([A-Za-z0-9_-]{1,128})(?:\/(app|print|who))?\/?$/;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** Strip surrounding whitespace, bidi marks and angle brackets from a pasted link. */
function cleanLinkInput(input: string): string {
  return input
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim()
    .replace(/^<(.+)>$/, "$1")
    .trim();
}

/**
 * Normalize an external link typed without a scheme (e.g. "booking.com/hotel")
 * to "https://…". Leaves already-schemed http(s) links intact and empty strings empty.
 */
export function normalizeExternalLink(input: string): string {
  const value = cleanLinkInput(input);
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  if (SCHEME.test(value)) return value;
  if (/\s/.test(value)) return value;
  return `https://${value.replace(/^\/+/, "")}`;
}

export function tripAppEntryPath(input: string): string | null {
  const value = cleanLinkInput(input);
  if (!value) return null;
  if (CODE.test(value)) return `/i/${value}/app`;
  if (/\s/.test(value)) return null;
  // Accept links without https:// (and normalize http:// to https://).
  let candidate = value;
  if (/^http:\/\//i.test(candidate)) candidate = "https://" + candidate.slice(7);
  else if (!SCHEME.test(candidate)) candidate = "https://" + candidate.replace(/^\/+/, "");
  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase();
    const validHost = BRAND_HOSTS.itineraries.includes(host) || host === "app.whitegloveitineraries.com";
    if (url.protocol !== "https:" || !validHost || url.port || url.username || url.password) return null;
    if (/^\/join\/?$/.test(url.pathname)) {
      const hash = new URLSearchParams(url.hash.slice(1));
      const token = hash.get("invite");
      if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) return `/join#invite=${token}`;
      const personal = hash.get("c")?.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      if (personal && /^[A-Z0-9]{10}$/.test(personal)) return `/join#c=${personal}`;
      return null;
    }
    const match = LINK_PATH.exec(url.pathname);
    if (!match) return null;
    if (match[3] === "who") return `/${match[1]}/${match[2]}/who`;
    const screen = url.searchParams.get("screen");
    return `/${match[1]}/${match[2]}/app${match[1] === "t" && (screen === "messages" || screen === "alerts") ? `?screen=${screen}` : ""}`;
  } catch {
    return null;
  }
}
