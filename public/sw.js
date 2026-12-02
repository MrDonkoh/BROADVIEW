/**
 * GRIMS — Service Worker
 *
 * Makes the Offline Desk (/offline) open without internet:
 *   - caches the /offline page, its scripts/styles, the MASLOC brand images and icons;
 *   - when a page can't load because there is no connection, shows the Offline Desk instead.
 * API responses (client data, payments) are NEVER cached here — offline data lives in the
 * Offline Desk's own browser storage (IndexedDB) and is tied to the signed-in user.
 */

const CACHE_NAME = "grims-shell-v2";
const OFFLINE_URL = "/offline";
const STATIC_URLS = [
  "/manifest.webmanifest",
  "/icons/icon-192x192.svg",
  "/icons/icon-512x512.svg",
  "/brand/masloc-emblem.png",
  "/brand/masloc-logo-full.png",
  "/brand/masloc-letterhead.png",
];

/** Fetch /offline and cache it together with every script and stylesheet it references. */
async function cacheOfflineShell() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(STATIC_URLS.map((u) => cache.add(u).catch(() => null)));
  const res = await fetch(OFFLINE_URL, { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put(OFFLINE_URL, res);
  const assets = new Set();
  const re = /(?:src|href)="(\/_next\/[^"]+)"/g;
  let m;
  while ((m = re.exec(html))) assets.add(m[1].replace(/&amp;/g, "&"));
  // Next.js also lists lazy chunks inside the page's inline script
  const re2 = /"(\/_next\/static\/[^"\\]+\.(?:js|css))"/g;
  while ((m = re2.exec(html))) assets.add(m[1]);
  await Promise.all([...assets].map((u) => cache.add(u).catch(() => null)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheOfflineShell().catch(() => null).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "REFRESH_OFFLINE_SHELL") {
    event.waitUntil(cacheOfflineShell().catch(() => null));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // Page loads: try the network; with no connection, open the Offline Desk.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (
          (await cache.match(OFFLINE_URL)) ||
          new Response("GRIMS needs an internet connection the first time it is opened on this device.", { status: 503, headers: { "Content-Type": "text/plain" } })
        );
      })
    );
    return;
  }

  // Built scripts/styles have unique names: serve from cache, otherwise fetch and keep a copy.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) cache.put(request, res.clone());
        return res;
      })
    );
    return;
  }

  // Brand images, icons, manifest: network first, cached copy when offline.
  if (url.pathname.startsWith("/brand/") || url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      fetch(request)
        .then(async (res) => {
          if (res.ok) (await caches.open(CACHE_NAME)).put(request, res.clone());
          return res;
        })
        .catch(async () => (await caches.match(request)) || Response.error())
    );
  }
});
