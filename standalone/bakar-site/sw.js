// Keeps the app working with no signal on site. Everything is served from the
// cache first and refreshed in the background, so an update reaches the phone
// on the visit after it is published.
const CACHE = "bakar-v1";
const FILES = [
  "./", "index.html", "app.js", "manifest.webmanifest",
  "vendor/jspdf.umd.min.js", "vendor/html2canvas.min.js",
  "fonts/heebo-hebrew-400-normal.woff2", "fonts/heebo-hebrew-700-normal.woff2", "fonts/heebo-hebrew-800-normal.woff2",
  "fonts/heebo-latin-400-normal.woff2", "fonts/heebo-latin-700-normal.woff2", "fonts/heebo-latin-800-normal.woff2",
  "icon-192.png", "icon-512.png", "apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("bakar-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req, { ignoreSearch: true });
      const fresh = fetch(req)
        .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => hit);
      if (hit) { e.waitUntil(fresh); return hit; }
      return fresh;
    }),
  );
});
