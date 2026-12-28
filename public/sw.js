/* GolpoNeer service worker — minimal installability & allowlisted offline reader boot. */
const BUILD_VERSION = /*__SW_BUILD_VERSION__*/ "v1";
const PRECACHE_ASSETS = /*__SW_PRECACHE_ASSETS__*/ [];
const PRECACHE_CACHE = "golponeer-precache-" + BUILD_VERSION;
const ASSETS_CACHE = "golponeer-assets-" + BUILD_VERSION;
const EXPECTED_CACHES = new Set([PRECACHE_CACHE, ASSETS_CACHE]);
const OFFLINE_URL = "/offline.html";
const OFFLINE_SHELL_KEY = "/__offline_shell__";
const AUTH_QUERY_RE = /auth|token|code/i;
const HASHED_ASSET_RE = /\.(?:js|css|woff2?)$/i;

function isOfflineShellRoute(pathname) {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (clean === "/library/offline") return true;
  if (/^\/stories\/[^/]+\/[^/]+$/.test(clean)) return true;
  if (/^\/stories\/[^/]+\/[^/]+\/[^/]+$/.test(clean)) return true;
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(PRECACHE_CACHE).then(async (cache) => {
      await cache.add(new Request(OFFLINE_URL, { cache: "reload" }));

      const safeAssets = Array.isArray(PRECACHE_ASSETS)
        ? PRECACHE_ASSETS.filter((p) => typeof p === "string" && p.startsWith("/assets/"))
        : [];
      if (safeAssets.length > 0) {
        await cache.addAll(safeAssets.map((p) => new Request(p, { cache: "reload" })));
      }

      try {
        const res = await fetch("/", { cache: "reload", redirect: "manual" });
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (res.ok && res.type === "basic" && !res.redirected && ct.includes("text/html")) {
          await cache.put(new Request(OFFLINE_SHELL_KEY), res);
        }
      } catch {
        // Offline during install: /offline.html remains precached as fallback.
      }
    })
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
        if (isOfflineShellRoute(url.pathname)) {
          const shell = await caches.match(OFFLINE_SHELL_KEY);
          if (shell) return shell;
        }
        const fallback = await caches.match(OFFLINE_URL);
        return (
          fallback ||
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
      caches.open(PRECACHE_CACHE).then(async (precache) => {
        const preHit = await precache.match(request);
        if (preHit) return preHit;
        const assetsCache = await caches.open(ASSETS_CACHE);
        const hit = await assetsCache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response && response.status === 200 && response.type === "basic") {
          assetsCache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
    );
  }
});
