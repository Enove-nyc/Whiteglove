import { contentSecurityPolicy, reportingEndpointsHeader } from "./csp-policy";

/**
 * The headers every response from the site carries (next.config.ts, `headers()`,
 * source "/:path*"). One list, so the Worker's own answers (lib/prerendered-front.ts,
 * lib/light-api.ts), which never pass through Next, send exactly what Next sends.
 * Change a header here and both follow.
 */
export const CSP_REPORT_PATH = "/api/csp-report";

export function siteResponseHeaders(): Array<{ key: string; value: string }> {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "SAMEORIGIN" },
    // Cross-origin requests still carry the origin, so partner
    // attribution that reads a referrer keeps working; the path a
    // visitor was reading does not leave the site.
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
    { key: "Reporting-Endpoints", value: reportingEndpointsHeader(CSP_REPORT_PATH) },
    { key: "Content-Security-Policy", value: contentSecurityPolicy(CSP_REPORT_PATH) },
  ];
}

/** What Next adds to every App Router answer: it varies on the router's request headers. */
export const NEXT_ROUTER_VARY = "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch";

/** Set the site headers on a Headers object (computed once per isolate). */
let cached: Array<{ key: string; value: string }> | null = null;
export function applySiteResponseHeaders(headers: Headers): Headers {
  cached ??= siteResponseHeaders();
  for (const { key, value } of cached) headers.set(key, value);
  return headers;
}
