/* TaskFlow service worker: the offline app shell. User data is never cached here;
   it lives in IndexedDB and is cleared on sign-out. Bump VERSION to invalidate caches. */
const VERSION = "v2";
const STATIC_CACHE = `tf-static-${VERSION}`;
const PAGE_CACHE = `tf-pages-${VERSION}`;

/** Serves every project address offline; the page reads the real id from the URL. */
const PROJECT_SHELL = "/projects/__shell__";
const SHELL_ROUTES = ["/", "/inbox", "/tasks", "/calendar", "/board", "/projects", "/planner", "/habits", "/focus", "/goals", "/analytics", "/assistant", "/notifications", "/settings", PROJECT_SHELL];
const STATIC_ASSETS = ["/manifest.webmanifest", "/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(STATIC_ASSETS.map((u) => cache.add(u)));
      await self.skipWaiting();
    })(),
  );
});

/**
 * Fetches each app route not yet held, so every screen opens offline, including its JS and CSS.
 * One at a time, and only one run at once: this happens while the user is using the app, and
 * must not crowd out the page's own requests, especially on a phone connection.
 */
let warming = null;
function warmShell() {
  warming ??= (async () => {
    const pages = await caches.open(PAGE_CACHE);
    const assets = await caches.open(STATIC_CACHE);
    for (const route of SHELL_ROUTES) {
      try {
        if (await pages.match(route)) continue;
        const res = await fetch(route, { credentials: "same-origin", redirect: "follow" });
        if (!res.ok || res.redirected) continue;
        await pages.put(route, res.clone());
        const html = await res.text();
        const urls = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]))];
        for (const u of urls) {
          if (!(await assets.match(u))) await assets.add(u).catch(() => {});
        }
      } catch {
        /* offline or signed out: the next signed-in start tries again */
      }
    }
  })().finally(() => {
    warming = null;
  });
  return warming;
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, PAGE_CACHE]);
      await Promise.all((await caches.keys()).filter((k) => !keep.has(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "CLEAR_PAGES") event.waitUntil(caches.delete(PAGE_CACHE));
  if (event.data?.type === "WARM_SHELL") event.waitUntil(warmShell());
});

const NAV_FALLBACK = (pathname) => (pathname.startsWith("/projects/") ? PROJECT_SHELL : "/");

async function handleNavigation(request) {
  const url = new URL(request.url);
  const pages = await caches.open(PAGE_CACHE);
  try {
    const res = await fetch(request);
    // Only real app pages are stored: never the login page a redirect lands on.
    if (res.ok && !res.redirected && SHELL_ROUTES.includes(url.pathname)) await pages.put(url.pathname, res.clone());
    return res;
  } catch {
    const cached = (await pages.match(url.pathname)) || (await pages.match(NAV_FALLBACK(url.pathname)));
    if (cached) return cached;
    return new Response(OFFLINE_HTML, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
}

const OFFLINE_HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TaskFlow is offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c0e;color:#eceef1;font:14px system-ui;text-align:center;padding:24px}p{color:#a0a5af}</style><div><h1 style="font-size:18px">You're offline</h1><p>Sign in once while connected and TaskFlow will open offline from then on.</p></div></html>`;

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Data and auth always go to the network; the sync engine handles failure.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  // In-app navigation data. Failing here makes Next.js fall back to a full page load,
  // which is then answered from the page cache above.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  // Fingerprinted build output never changes, so cache-first is always right.
  if (url.pathname.startsWith("/_next/static/") || STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) await cache.put(request, res.clone());
        return res;
      })(),
    );
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href || "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if ("focus" in w) {
          await w.focus();
          if ("navigate" in w) await w.navigate(href);
          return;
        }
      }
      await self.clients.openWindow(href);
    })(),
  );
});
