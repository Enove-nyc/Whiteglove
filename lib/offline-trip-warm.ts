/**
 * Keep the trip page that is open right now readable offline (BUG-006).
 *
 * A trip opened from inside the app (entering a trip code, tapping an invitation
 * or a saved trip) arrives by client-side navigation: the browser fetches an RSC
 * payload, never the page itself, so the service worker had no page to cache and
 * an offline reload showed only "You're offline". This asks the worker to fetch
 * and keep the page once, with the traveler's own cookies, together with the
 * static files it needs (public/sw.js, the wg-offline-trip message).
 *
 * Only when it is needed: a trip page loaded as a full navigation through the
 * worker was already cached on the way in, so it does not ask, and the server
 * sees no extra request. The first visit, before the worker controls the tab,
 * does ask, because that load never went through the worker. Best effort and silent, like the rest of the offline
 * layer: no worker, no controller or no answer simply means nothing was kept.
 */

const TRIP_APP_PATH = /^\/(?:i|t)\/[A-Za-z0-9_-]{1,128}\/app\/?$/;

/** True when the document itself was loaded at a different path than the one now showing. */
export function arrivedByClientNavigation(currentPath: string, documentUrl: string | undefined, origin: string): boolean {
  if (!documentUrl) return false;
  try {
    return new URL(documentUrl, origin).pathname !== currentPath;
  } catch {
    return false;
  }
}

/**
 * Warm when the worker cannot already have this page: it arrived by client
 * navigation, or the document loaded before any worker controlled the tab (the
 * very first visit, when the worker installs during the page load).
 */
export function shouldWarmTrip(currentPath: string, documentUrl: string | undefined, origin: string, controlledAtLoad = true): boolean {
  if (!TRIP_APP_PATH.test(currentPath)) return false;
  return !controlledAtLoad || arrivedByClientNavigation(currentPath, documentUrl, origin);
}

const warmed = new Set<string>();

export async function warmTripForOffline(): Promise<{ kept: number } | null> {
  if (typeof window === "undefined" || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (!navigator.onLine) return null;
  const path = window.location.pathname;
  const documentEntry = performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined;
  const controlledAtLoad = navigator.serviceWorker.controller !== null;
  if (!shouldWarmTrip(path, documentEntry?.name, window.location.origin, controlledAtLoad) || warmed.has(path)) return null;
  warmed.add(path);
  try {
    const registration = await navigator.serviceWorker.ready;
    const worker = navigator.serviceWorker.controller ?? registration.active;
    if (!worker) return null;
    return await new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => resolve(null), 30_000);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timer);
        resolve(event.data?.ok ? { kept: Number(event.data.kept) || 0 } : null);
      };
      worker.postMessage({ type: "wg-offline-trip", pages: [path] }, [channel.port2]);
    });
  } catch {
    warmed.delete(path);
    return null;
  }
}
