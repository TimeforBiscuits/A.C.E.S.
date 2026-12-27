// A.C.E.S. service worker: app shell precached, portraits & fonts cached on first use.
const VERSION = 'aces-v3';
const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/style.css",
  "fonts/fonts.css",
  "fonts/silkscreen-latin-400-normal.woff2",
  "fonts/silkscreen-latin-700-normal.woff2",
  "fonts/vt323-latin-400-normal.woff2",
  "js/app.js",
  "js/audio.js",
  "js/mul.js",
  "js/portraits.js",
  "js/rules.js",
  "js/pdf.js",
  "js/store.js",
  "js/ui.js",
  "js/views/campaign.js",
  "js/views/company.js",
  "js/views/main.js",
  "js/views/mechbay.js",
  "js/views/pilots.js",
  "js/views/sortie.js",
  "js/views/stats.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-180.png"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never cache Master Unit List lookups.
  if (url.hostname.includes('masterunitlist')) return;
  const sameOrigin = url.origin === location.origin;
  const isFont = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!sameOrigin && !isFont) return;
  // Network-first for the app shell (so updates arrive), cache-first for images & fonts.
  const cacheFirst = isFont || /\.(jpg|png|woff2)$/.test(url.pathname);
  if (cacheFirst) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok || res.type === 'opaque') caches.open(VERSION).then((c) => c.put(req, res.clone()));
            return res;
          }),
      ),
    );
  } else {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
    );
  }
});
