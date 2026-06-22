/* ===========================================================
   SAURAV NOTES — service-worker.js
   -----------------------------------------------------------
   Strategy:
   - App shell (HTML/CSS/JS/icons/fonts) is precached on install
     and served cache-first, with a network update running in
     the background (stale-while-revalidate) so the app works
     offline and still stays fresh.
   - Navigations (HTML pages) use network-first with a cache
     fallback, so a logged-in admin / browsing student can still
     open pages while offline.
   - Requests to Supabase (a different origin: REST, Storage,
     Auth) are ALWAYS passed straight to the network and never
     cached — notes, uploads and logins must stay live and never
     served stale.
   =========================================================== */

const CACHE_VERSION = "v1";
const CACHE_NAME = "saurav-notes-" + CACHE_VERSION;

const APP_SHELL = [
  "./",
  "./index.html",
  "./subject.html",
  "./admin.html",
  "./manifest.json",
  "./css/styles.css",
  "./css/subject.css",
  "./css/admin.css",
  "./js/app.js",
  "./js/subject.js",
  "./js/admin.js",
  "./js/supabase.js",
  "./assets/icon.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png"
];

/* ===========================================================
   INSTALL — precache the app shell
   =========================================================== */
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

/* ===========================================================
   ACTIVATE — drop old cache versions
   =========================================================== */
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("saurav-notes-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

/* ===========================================================
   FETCH — routing
   =========================================================== */
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return; // never intercept POST/PUT/DELETE (uploads, deletes, auth)

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;

  // Never touch Supabase (or any third-party) traffic — always go live.
  if (!isSameOrigin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});

/* ---------- Strategy: network-first (HTML navigations) ---------- */
async function networkFirst(request) {
  try {
    const fresh = await fetch(request);
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, fresh.clone());
    return fresh;
  } catch (_err) {
    const cached = await caches.match(request);
    if (cached) return cached;
    return caches.match("./index.html");
  }
}

/* ---------- Strategy: stale-while-revalidate (CSS/JS/icons/fonts) ---------- */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const networkUpdate = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  return cached || networkUpdate || fetch(request);
}

/* ===========================================================
   Allow the page to trigger an immediate activation, e.g. after
   showing a "new version available" prompt.
   =========================================================== */
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});
