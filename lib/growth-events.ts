/** Aggregate labels only. Never send referrer URLs, invitation codes or user IDs. */
export const GROWTH_EVENTS = ["session", "returning_session", "app_install", "source_search", "source_direct", "source_social", "source_shared", "source_other"] as const;
export type GrowthEvent = (typeof GROWTH_EVENTS)[number];
export function isGrowthEvent(value: unknown): value is GrowthEvent {
  return typeof value === "string" && (GROWTH_EVENTS as readonly string[]).includes(value);
}
export function trafficSource(referrer: string, origin: string, shared: boolean): GrowthEvent {
  if (shared) return "source_shared";
  if (!referrer) return "source_direct";
  try {
    const ref = new URL(referrer);
    if (ref.origin === origin) return "source_direct";
    const host = ref.hostname.toLowerCase();
    if (/^(?:www\.)?google\.[a-z.]+$/.test(host) || /(^|\.)(bing\.com|duckduckgo\.com|search\.yahoo\.com|search\.brave\.com)$/.test(host)) return "source_search";
    if (/(^|\.)(facebook\.com|instagram\.com|tiktok\.com|reddit\.com|pinterest\.com|linkedin\.com|x\.com|twitter\.com|t\.co)$/.test(host)) return "source_social";
    return "source_other";
  } catch { return "source_other"; }
}
export function isGrowthPublicPath(path: string): boolean {
  return path === "/" || ["/itinerary", "/book", "/login", "/app", "/sample-itinerary", "/sample-itineraries", "/assistant", "/about", "/contact", "/pricing", "/privacy", "/terms", "/transfers", "/esim", "/travel-insurance"].includes(path)
    || /^\/sample-itineraries\/[a-z0-9-]+$/.test(path) || /^\/find\/[a-z-]+$/.test(path);
}
