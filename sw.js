const CACHE_NAME = 'plainreader-shell-v34';
const SHELL_ASSETS = [
  './',
  './index.html',
  './reader.html',
  './catalog.css?v=32.2',
  './enhancements.css?v=32.2',
  './ambient-studio.css?v=32.2',
  './style.css?v=32.2',
  './sync.js?v=32.2',
  './catalog.js?v=32.2',
  './ambient-studio.js?v=32.2',
  './enhancements.js?v=32.2',
  './app.js?v=32.2',
  './manifest.json',
  './icon-192.png',
  './icon.png',
  './favicon-32x32.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Pass-through cross-origin requests (GitHub API, Archive.org, YouTube, Gemini, etc.)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never serve stale sync payload
  if (url.pathname.endsWith('/user-data.json') || url.pathname === '/user-data.json') {
    return;
  }

  // Network-first for same-origin shell & navigation, fallback to cache offline
  event.respondWith(
    fetch(req)
      .then((networkResp) => {
        if (networkResp && networkResp.ok && networkResp.type === 'basic') {
          const clone = networkResp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return networkResp;
      })
      .catch(() => caches.match(req).then((cached) => {
        if (cached) return cached;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return undefined;
      }))
  );
});
