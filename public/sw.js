// White Glove service worker. Provides installability + basic offline
// resilience.
//
// IMPORTANT: this build emits stable (non content-hashed) filenames for the
// app's JavaScript under /_next/static. Serving those cache-first meant a
// browser kept running the first copy of the app it ever cached, so new
// releases never reached people even though the server had them. Code and
// styles are therefore network-first: the newest version always wins when
// online, and the cache is only a fallback when offline. Only truly static
// media (images, fonts) is cache-first.
// v10: per-URL precache with retry and an always-present offline shell
// (BUG-005), trip pages cached after in-app navigation (BUG-006), and 5xx /
// Cloudflare 1102 answers treated as failures (BUG-007). The bump also makes
// installs left empty by v9 start over.
const CACHE = "wg-cache-v10";
const CACHE_PREFIX = "wg-cache-";

/**
 * The day's documents, kept on purpose.
 *
 * SEPARATE FROM EVERYTHING ELSE, AND NEVER FILLED BY ACCIDENT. A boarding pass
 * carries a full name and a booking reference; the route that serves one says
 * `private, no-store` and means it, and nothing here changes that for the
 * ordinary case. This worker writes this cache ONLY when a traveler has
 * explicitly asked for their documents to be available without signal — see
 * the wg-offline-keep message below and components/OfflineDocuments.tsx for the
 * words they agree to. (The trip wallet in lib/offline-trip-store.ts also uses
 * it as a fallback when IndexedDB refuses a document, under a private
 * /__wg-offline-doc/ path no request ever asks this worker for.)
 *
 * It is its own cache so it can be emptied on its own: turning the offer off,
 * or signing out, deletes exactly this and nothing else.
 */
const OFFLINE_DOCS = "wg-offline-docs-v1";
const ATTACHMENTS = "/api/account/attachments";
const OFFLINE_URL = "/offline";
// /offline first: it is the one entry offline navigation cannot do without.
const PRECACHE = [OFFLINE_URL, "/", "/icon-192.png", "/icon-512.png"];
const PRECACHE_ATTEMPTS = 3;
const RETRY_DELAY_MS = 500;
// A trip opened in the companion app: /i/{code}/app or /t/{id}/app.
const TRIP_APP_PATH = /^\/(?:i|t)\/[A-Za-z0-9_-]{1,128}\/app\/?$/;
// The /_next/static files a cached page needs to render offline.
const STATIC_ASSET = /\/_next\/static\/[^"'\s)\\<>]+/g;
const MAX_PAGE_ASSETS = 80;

/**
 * The last-resort offline page, built into the worker itself.
 *
 * Used only when /offline could not be fetched during install (BUG-005: the
 * precache hit a 503 and v9 then activated with an empty cache, so every
 * offline navigation was the browser's own error page) and when the cache has
 * lost it since. Self-contained on purpose: no stylesheet, script or image to
 * fetch, because there is no network.
 */
const OFFLINE_SHELL_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<title>You're offline | White Glove</title>" +
  "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;" +
  "background:#f8f5ef;color:#15204A;font:16px/1.5 system-ui,-apple-system,sans-serif;padding:20px;box-sizing:border-box}" +
  "main{max-width:28rem;text-align:center}h1{font-size:1.4rem;margin:0 0 .5rem}p{margin:0 0 1.25rem;color:#475569}" +
  "a{display:inline-block;min-height:44px;line-height:44px;padding:0 1.25rem;border-radius:12px;background:#15204A;color:#fff;" +
  "text-decoration:none;font-weight:600}</style></head><body><main><h1>You're offline</h1>" +
  "<p>Pages you already opened still work.</p>" +
  '<a href="" onclick="location.reload();return false">Try again</a></main></body></html>';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function offlineShellResponse() {
  return new Response(OFFLINE_SHELL_HTML, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "x-wg-offline-shell": "built-in" },
  });
}

/**
 * A server answer that is no answer: any 5xx, including Cloudflare's 1102
 * ("Worker exceeded resource limits"), which reaches the browser as a 503 with
 * Cloudflare's own error page. Treated like a network failure, so a cached copy
 * wins over the error page (BUG-007).
 */
function isServerFailure(res) {
  return !res || res.status >= 500;
}

/** A response worth keeping: a real, same-origin 200 that was not redirected. */
function isStorable(res) {
  return Boolean(res && res.status === 200 && res.type === "basic" && !res.redirected);
}

/**
 * Pages that belong to one signed-in person, and must not outlive their session.
 *
 * Every successful navigation is cached by networkFirst below — which is what
 * makes a trip readable at a gate with no signal — and also meant a rendered
 * itinerary, carrying its flight numbers, hotel and the client's name, stayed
 * on the device after they signed out. Nothing deliberate put it there:
 * visiting the page was enough.
 *
 * These prefixes are swept on sign-out (see forgetPrivate + the wg-offline-forget
 * message). Public pages are left alone — a cached destination guide is nobody's
 * business but the site's, and clearing the whole cache would take the offline
 * shell (/offline) with it.
 */
const PRIVATE_PREFIXES = [
  "/command-center",
  "/itinerary",
  "/my-route",
  "/account",
  "/advisor",
  "/clients",
  "/commissions",
  "/library",
  "/forms",
  "/form/",
  "/pipeline",
  "/payments",
  "/pay/",
  "/proposal",
  "/group",
  "/app",
  "/i/",
  "/f/",
  "/p/",
  "/t/",
  "/r/",
];

function isPrivatePath(pathname) {
  return PRIVATE_PREFIXES.some((prefix) =>
    prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(prefix + "/"),
  );
}

function isTripAppPath(pathname) {
  return TRIP_APP_PATH.test(pathname);
}

/**
 * Which navigations may be kept for offline reading.
 *
 * Public pages, the trip companion pages and the two app home screens. Other
 * signed-in pages (account, payments, the advisor's client tools) are no longer
 * kept at all: they are personal, nobody needs them at a gate, and the less
 * personal HTML on a device the less there is to sweep on sign-out. What is
 * kept stays on this device only, in this browser's own cache, and private
 * paths are still swept on sign-out by forgetPrivate below.
 */
function isOfflinePage(pathname) {
  if (isTripAppPath(pathname)) return true;
  if (pathname === "/app" || pathname === "/advisor") return true;
  return !isPrivatePath(pathname);
}

function isHtml(res) {
  return (res.headers.get("content-type") || "").includes("text/html");
}

/** Fetch one URL for the cache, retrying a failure or a 5xx with a short backoff. */
async function fetchForCache(url, attempts = PRECACHE_ATTEMPTS) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      // `redirect: "manual"`: signed in, "/" redirects to /app; a redirect is
      // not something to precache, and is simply skipped.
      const res = await fetch(new Request(url, { cache: "reload", credentials: "same-origin", redirect: "manual" }));
      if (isStorable(res)) return res;
      if (!isServerFailure(res)) return null; // a 3xx or 4xx will not improve on retry
    } catch {
      // A network failure: retry below.
    }
    if (attempt < attempts) await sleep(RETRY_DELAY_MS * attempt);
  }
  return null;
}

/**
 * The /_next/static files a cached page references, so it can render offline.
 *
 * A page loaded once while online has normally pulled these through the fetch
 * handler already. A page cached in the background (the trip warm-up below, or
 * /offline at install) has not, which is why /offline used to come back offline
 * as unstyled text. Only files not already cached are fetched.
 */
async function cachePageAssets(cache, html) {
  const urls = [...new Set(html.match(STATIC_ASSET) || [])].slice(0, MAX_PAGE_ASSETS);
  let added = 0;
  for (const path of urls) {
    try {
      if (await cache.match(path)) continue;
      const res = await fetch(path, { credentials: "same-origin" });
      if (isStorable(res)) {
        await cache.put(path, res);
        added += 1;
      }
    } catch {
      // One missing file must not abandon the rest.
    }
  }
  return added;
}

/** Store one page, and the static files it needs. */
async function putPage(cache, url, res) {
  const html = isHtml(res) ? await res.clone().text() : "";
  await cache.put(url, res);
  if (html) await cachePageAssets(cache, html);
}

/** The offline page from an older cache of this worker, if one still has it. */
async function previousOfflinePage() {
  try {
    for (const name of await caches.keys()) {
      if (name === CACHE || !name.startsWith(CACHE_PREFIX)) continue;
      const res = await (await caches.open(name)).match(OFFLINE_URL);
      if (res && !res.headers.get("x-wg-offline-shell")) return res;
    }
  } catch {
    // Nothing older to borrow from.
  }
  return null;
}

/**
 * Install: every entry fetched on its own, with retries (BUG-005).
 *
 * v9 used `cache.addAll(PRECACHE)`, which is all-or-nothing, and swallowed its
 * error: one 503 on "/" or "/offline" (BUG-001) left the cache EMPTY while the
 * worker still activated, and every offline navigation after that was the
 * browser's own error page. Now one failed entry costs only itself, and
 * /offline is guaranteed: the real page if it can be fetched, the copy an older
 * cache already holds if not, and the built-in shell as the last resort. If
 * even the built-in shell cannot be written (storage refused), this rejects, so
 * the install fails cleanly and the previous worker stays in charge.
 */
async function precache() {
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const url of PRECACHE) {
    const res = await fetchForCache(url);
    if (!res) {
      missing.push(url);
      continue;
    }
    try {
      await putPage(cache, url, res);
    } catch {
      missing.push(url);
    }
  }
  if (!(await cache.match(OFFLINE_URL))) {
    const borrowed = await previousOfflinePage();
    await cache.put(OFFLINE_URL, borrowed || offlineShellResponse());
  }
  return missing;
}

/**
 * Fill in what install could not fetch, once the network is back.
 *
 * Run (at most once per worker start-up) after a navigation succeeds: the
 * missing precache entries, and a real /offline in place of the built-in shell.
 */
let topUpDone = false;
async function topUpPrecache() {
  if (topUpDone) return;
  topUpDone = true;
  try {
    const cache = await caches.open(CACHE);
    for (const url of PRECACHE) {
      const have = await cache.match(url);
      if (have && !have.headers.get("x-wg-offline-shell")) continue;
      const res = await fetchForCache(url, 1);
      if (res) await putPage(cache, url, res);
    }
  } catch {
    topUpDone = false; // try again after a later navigation
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache());
  self.skipWaiting();
});

/**
 * Trip pages a traveler already had offline, carried over into the new cache.
 *
 * Activation deletes every older cache (stale app code must go), and with it
 * the itineraries the traveler opened for the trip. A release landing the
 * night before a flight would otherwise empty them. Only trip pages move; old
 * code and other pages do not.
 */
async function carryOverTripPages() {
  const target = await caches.open(CACHE);
  for (const name of await caches.keys()) {
    if (name === CACHE || !name.startsWith(CACHE_PREFIX)) continue;
    const old = await caches.open(name);
    for (const req of await old.keys()) {
      if (!isTripAppPath(new URL(req.url).pathname)) continue;
      if (await target.match(req, { ignoreVary: true })) continue;
      const res = await old.match(req, { ignoreVary: true });
      if (res) await target.put(req, res);
    }
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    carryOverTripPages()
      .catch(() => {})
      .then(() => caches.keys())
      // Everything EXCEPT the current cache and the documents a traveler asked
      // to keep. Sweeping that one away on a routine release would empty their
      // passes the morning of a flight, which is the one moment this exists for.
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OFFLINE_DOCS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** A cached copy of this page: the exact URL, then (for a trip) its path alone. */
async function cachedPage(req) {
  const exact = await caches.match(req, { ignoreVary: true });
  if (exact) return exact;
  const url = new URL(req.url);
  if (url.search && isTripAppPath(url.pathname)) return caches.match(url.origin + url.pathname, { ignoreVary: true });
  return undefined;
}

async function offlinePage() {
  return (await caches.match(OFFLINE_URL, { ignoreVary: true })) || offlineShellResponse();
}

/**
 * When the network gave nothing usable: a cached copy first. For a navigation
 * with no copy, a real server answer (a 5xx) is passed on as it is, because the
 * device is online and "You're offline" would be untrue; with no answer at all
 * it is the offline page, never null (null is what WebKit showed as "Returned
 * response is null"). Other requests get a clean network error.
 */
async function fallback(req, isNav, serverAnswer) {
  const cached = isNav ? await cachedPage(req) : await caches.match(req);
  if (cached) return cached;
  if (serverAnswer) return serverAnswer;
  return isNav ? offlinePage() : Response.error();
}

// Network-first: use the network when we can, fall back to the cache offline.
//
// `cache: "reload"` is the crucial part, not a detail — and it is stronger than
// the `no-cache` this used to use. The app's JS under /_next/static keeps
// STABLE filenames across releases but is served `Cache-Control: immutable,
// max-age=1y`. `immutable` tells the browser never even to REVALIDATE for a
// year, so an already-cached chunk is frozen: `no-cache` asks it to revalidate,
// which an aggressive HTTP cache can still answer from its own frozen copy.
// `reload` bypasses the HTTP cache for the request outright and repopulates it,
// which is what actually forces a new deploy's code into an already-installed
// app. (The proper server-side fix — not serving a stable filename as immutable
// — rides in next.config alongside this; this is the belt to that suspenders,
// and the only half that can un-freeze a copy already cached as immutable.)
function networkFirst(req, event) {
  const isNav = req.mode === "navigate";
  const pathname = new URL(req.url).pathname;
  const store = (res) => {
    if (isStorable(res) && (!isNav || isOfflinePage(pathname))) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(isNav ? req.url : req, copy)).catch(() => {});
    }
    return res;
  };
  // NAVIGATIONS FETCH NORMALLY — no `cache: "reload"`.
  //
  // A page's HTML is served `no-store` (see the response headers), so it is
  // never frozen in the HTTP cache and needs none of the reload bypass that the
  // app CODE below does. Worse, `cache: "reload"` on the navigation path is what
  // some mobile networks, carrier proxies and Android WebViews reset outright —
  // and a reset is a rejected fetch, which drops a perfectly online page to the
  // offline shell. That is the "You're offline while online" report. A plain
  // credentialed fetch always hits the network for the no-store HTML and does
  // not trip those intermediaries.
  //
  // App CODE keeps `cache: "reload"`: those /_next/static files ARE served
  // immutable, so without the bypass an already-installed app would keep running
  // a year-old copy of its own code. A navigation Request also cannot be rebuilt
  // through `new Request(req, init)` (the constructor rejects a navigate-mode
  // request with a non-empty init), which is the other reason the two split.
  //
  // AND NAVIGATIONS DO NOT FOLLOW REDIRECTS HERE — `redirect: "manual"`.
  //
  // fetch() follows redirects by default, so a navigation to a path that 307s
  // arrived back here as the FINAL page carrying `redirected: true`. A service
  // worker may not answer a navigation with a redirected response — a
  // navigation's own redirect mode is "manual" — so the browser throws the
  // answer away and the tab shows a network error with the server having
  // returned 200 twice. Signed in, this site's "/" redirects to /app or
  // /advisor, so the home page failed for exactly the people who have the app
  // installed. Asking for the redirect unfollowed hands back an opaque
  // redirect, which the browser is allowed to follow itself, and the page
  // loads.
  const fresh = isNav
    ? fetch(req.url, { credentials: "same-origin", redirect: "manual" })
    : fetch(new Request(req, { cache: "reload" }));
  return fresh.then(
    (res) => {
      // A 5xx or Cloudflare 1102 is a failure, not a page: fall back (BUG-007).
      if (isServerFailure(res)) return fallback(req, isNav, res);
      // A bot check or challenge can answer 403 while a saved copy exists.
      if (isNav && res && (res.status === 403 || res.status === 429)) {
        return caches.match(req).then((cached) => cached || store(res));
      }
      if (isNav && event && res.ok) event.waitUntil(topUpPrecache());
      return store(res);
    },
    // A genuine network failure: a cached copy of this very page, else the
    // offline page for a navigation.
    () => fallback(req, isNav, null),
  );
}

/**
 * Put the trip's documents in the offline cache, on request.
 *
 * Fetched with credentials, because the route answers only to the account that
 * uploaded the file — an unauthenticated fetch would cache a 401 and hand it
 * back at the airport as though it were the pass. Only a real 200 is stored.
 */
async function keepDocuments(urls, pages) {
  const cache = await caches.open(OFFLINE_DOCS);
  let kept = 0;
  for (const url of urls || []) {
    try {
      const response = await fetch(url, { credentials: "include", cache: "no-store" });
      if (response && response.ok) {
        await cache.put(url, response.clone());
        kept += 1;
      }
    } catch {
      // One unreachable file must not abandon the rest.
    }
  }

  // The page that lists them, too — otherwise the files are on the device and
  // there is no way to reach them. Kept in the SAME cache as the documents, so
  // "remove them" and signing out take the itinerary with the passes rather
  // than leaving half of it behind. Its own failure is not counted against
  // `kept`, which is about the documents somebody asked for.
  for (const page of pages || []) {
    try {
      const response = await fetch(page, { credentials: "include", cache: "no-store" });
      if (response && response.ok) await cache.put(page, response.clone());
    } catch {
      // The page is already cached by ordinary navigation in most cases.
    }
  }

  return { kept, asked: (urls || []).length };
}

/**
 * Sweep every cached page belonging to the session that has just ended.
 *
 * Across every app-shell cache, whatever its version — this worker bumps its
 * cache name on its own release schedule, so a sweep pinned to one name would
 * miss a rendered itinerary sitting in the current one. The private pages are
 * the only ones removed; the public site and the /offline shell stay cached.
 */
async function forgetPrivate() {
  // The documents somebody chose to keep go wholesale — this cache holds
  // nothing else, so there is nothing to sift.
  await caches.delete(OFFLINE_DOCS);
  try {
    const names = await caches.keys();
    await Promise.all(
      names.map(async (name) => {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        await Promise.all(
          requests.filter((req) => isPrivatePath(new URL(req.url).pathname)).map((req) => cache.delete(req)),
        );
      }),
    );
  } catch {
    // A browser that will not open the cache has nothing in it to leak.
  }
}

/**
 * Keep a trip page for offline reading after it was opened inside the app.
 *
 * BUG-006: entering a trip code (or tapping a trip in the app) is a client-side
 * Next navigation. The browser fetches an RSC payload, not the page, so the
 * fetch handler never sees a navigation to cache, and an offline reload found
 * only /offline. The trip page asks for this once it has opened that way (see
 * lib/offline-trip-warm.ts); a page loaded as a full navigation is already
 * cached and does not ask.
 *
 * Only trip companion pages are accepted, only same-origin, and only a real 200.
 * Fetched with the traveler's own cookies, so the copy is exactly what they
 * would see on reload, and it stays on their device like any other cached page.
 * The page's /_next/static files are cached alongside it, so it renders.
 */
async function keepTripPages(pages) {
  const cache = await caches.open(CACHE);
  let kept = 0;
  for (const page of (pages || []).slice(0, 4)) {
    try {
      const url = new URL(page, self.location.origin);
      if (url.origin !== self.location.origin || !isTripAppPath(url.pathname)) continue;
      const key = url.origin + url.pathname;
      const res = await fetch(key, { credentials: "same-origin", redirect: "manual", cache: "no-store" });
      if (!isStorable(res) || !isHtml(res)) continue;
      await putPage(cache, key, res);
      kept += 1;
    } catch {
      // Left for the next open with a connection.
    }
  }
  return { kept };
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data.type !== "string") return;
  const reply = (payload) => {
    const port = event.ports && event.ports[0];
    if (port) port.postMessage(payload);
  };
  if (data.type === "wg-offline-keep") {
    event.waitUntil(
      keepDocuments(data.urls, data.pages).then(
        (result) => reply({ ok: true, ...result }),
        () => reply({ ok: false }),
      ),
    );
    return;
  }

  if (data.type === "wg-offline-trip") {
    event.waitUntil(
      keepTripPages(data.pages).then(
        (result) => reply({ ok: true, ...result }),
        () => reply({ ok: false }),
      ),
    );
    return;
  }

  // Signing out. The private navigation cache holds a rendered itinerary with
  // its flight numbers, hotel and client's name; leaving it on a borrowed or
  // shared computer after sign-out is the whole risk. The page also sweeps and
  // deletes the offline database directly — this is the tidy path for when the
  // worker is awake.
  if (data.type === "wg-offline-forget") {
    event.waitUntil(forgetPrivate().then(() => reply({ ok: true }), () => reply({ ok: false })));
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // leave partner/API/cross-origin alone

  /**
   * The one API path with an offline answer — and only ever as a fallback.
   *
   * BEFORE the /api/ bail-out below, which would otherwise return first and
   * leave this branch dead. The network is always tried first and its response
   * is never written here; this cache is filled only by wg-offline-keep above.
   * So a traveler who never asked for offline documents gets exactly the
   * behaviour they had before: the request goes out, and if there is no signal
   * it fails.
   */
  if (url.pathname === ATTACHMENTS) {
    const kept = () => caches.open(OFFLINE_DOCS).then((c) => c.match(req));
    event.respondWith(
      fetch(req)
        // A 5xx or 1102 is no document: the kept copy, if there is one, wins.
        .then(async (res) => (isServerFailure(res) ? (await kept()) || res : res))
        .catch(async () => {
          const cached = await kept();
          return (
            cached ||
            new Response("This document was not kept for offline use.", {
              status: 504,
              headers: { "content-type": "text/plain" },
            })
          );
        }),
    );
    return;
  }

  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/admin") || url.pathname.startsWith("/access")) return;

  // Pages and app code: always prefer the network so a new release takes effect
  // immediately. Matched by PATH as well as request destination — in a
  // WebView a dynamically-imported chunk or a preload can arrive with an empty
  // `destination`, so keying only on `=== "script"` let exactly the frozen
  // /_next/static chunks slip through to the immutable HTTP cache. The path
  // check closes that.
  if (
    req.mode === "navigate" ||
    req.destination === "script" ||
    req.destination === "style" ||
    url.pathname.startsWith("/_next/static/")
  ) {
    event.respondWith(networkFirst(req, event));
    return;
  }

  // Images and fonts don't change behaviour — cache-first is safe here.
  if (req.destination === "image" || req.destination === "font") {
    event.respondWith(
      caches.match(req).then((cached) =>
        cached ||
        fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => Response.error()),
      ),
    );
  }
});

// A flight delay, a cancellation, a gate change — see lib/push-notify.ts for
// what actually sends this and data/trip-alerts.ts for what earns one.
// Never shown for anything the traveler did not ask to be told about: the
// subscription this arrives on only exists because they turned it on inside
// their own trip's app.
self.addEventListener("push", (event) => {
  let payload = { title: "Your trip", body: "Something changed on your trip." };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {
    // A payload that doesn't parse as JSON is not a reason to show nothing.
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: payload.url || "/" },
    }),
  );
});

// Focus an already-open tab on the trip rather than always opening a new
// one — a traveler who taps a second delay notification should land back
// where they were, not accumulate tabs.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(url) && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
