const PROD_HOSTS = new Set([
  "whitegloveitineraries.com",
  "www.whitegloveitineraries.com",
  "whiteglovekoshertravel.com",
  "www.whiteglovekoshertravel.com",
]);

/**
 * The error-page test route is strictly preview-only:
 * - requires WGI_PREVIEW_ERROR_TEST === "1" (set only in preview WGI_CONFIG)
 * - rejects all production hostnames even if the flag were ever misconfigured
 */
export function isPreviewErrorTestAllowed(flag: string | undefined, rawHost: string | null | undefined): boolean {
  if (flag !== "1") return false;
  const host = (rawHost ?? "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  if (!host) return false;
  if (PROD_HOSTS.has(host)) return false;
  return true;
}
