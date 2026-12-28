/* GolpoNeer service worker — minimal installability & offline fallback only. */
const OFFLINE_CACHE = "golponeer-offline-v1";
const ASSETS_CACHE = "golponeer-assets-v1";
const EXPECTED_CACHES = new Set([OFFLINE_CACHE, ASSETS_CACHE]);
const OFFLINE_URL = "/offline.html";
const AUTH_QUERY_RE = /auth|token|code/i;
const HASHED_ASSET_RE = /\.(?:js|css)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(OFFLINE_CACHE).then((cache) =>
      cache.add(new Request(OFFLINE_URL, { cache: "reload" }))
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !EXPECTED_CACHES.has(key))
          .map((key) => caches.delete(key))
      )
    )
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (request.headers.has("authorization")) return;

  for (const key of url.searchParams.keys()) {
    if (AUTH_QUERY_RE.test(key)) return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match(OFFLINE_URL);
        return (
          cached ||
          new Response("Offline", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          })
        );
      })
    );
    return;
  }

  if (url.pathname.startsWith("/assets/") && HASHED_ASSET_RE.test(url.pathname)) {
    event.respondWith(
      caches.open(ASSETS_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response && response.status === 200 && response.type === "basic") {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
    );
  }
});
