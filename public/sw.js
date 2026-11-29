const VERSION = "v5";
const SHELL = `learnassist-shell-${VERSION}`;
const ASSETS = `learnassist-assets-${VERSION}`;
const PRECACHE = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/apple-touch-icon.png", "/sample-worksheet.pdf"];

function put(cache, key, res) {
  const copy = res.clone();
  caches.open(cache).then((c) => c.put(key, copy));
}

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("learnassist-") && k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname === "/login") return;

  if (req.mode === "navigate") {
    const shell = () => caches.match("/", { cacheName: SHELL });
    e.respondWith(
      fetch(req)
        .then(async (res) => {
          if (res.type === "opaqueredirect") return res;
          if (res.ok) {
            put(SHELL, "/", res);
            return res;
          }
          return (await shell()) || res;
        })
        .catch(async () => (await shell()) || Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) put(ASSETS, req, res);
            return res;
          }),
      ),
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => {
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) put(SHELL, req, res);
          return res;
        })
        .catch(() => hit);
      return hit || fresh;
    }),
  );
});
