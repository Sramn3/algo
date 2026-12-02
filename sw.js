// Aazhian Algo R&D - Ultra-Fast Stale-While-Revalidate Service Worker
const CACHE_NAME = 'aazhian-algo-rd-v45';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './vault_engine.js?v=45',
  './app.js',
  './manifest.json',
  './assets/favicon.jpg',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only handle GET requests for same-origin main portal assets
  if (event.request.method !== 'GET' || url.origin !== location.origin) {
    return;
  }

  // Bypass sub-apps and live Vault Sheet (never cache GDrive PIN checks!)
  if (url.pathname.startsWith('/gsrt') || url.pathname.startsWith('/gsinav') || url.pathname.startsWith('/GDrive')) {
    return;
  }

  // Ultra-Fast Stale-While-Revalidate for main portal (Instant 0ms cache + background refresh)
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.match(event.request).then((cachedResponse) => {
        const fetchPromise = fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            cache.put(event.request, networkResponse.clone());
          }
          return networkResponse;
        }).catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      });
    })
  );
});
