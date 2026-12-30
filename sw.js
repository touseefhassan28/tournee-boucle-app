const CACHE_NAME = 'tournee-phase2-v15';
const TILE_CACHE_NAME = 'matournee-tiles-v1';
const MAX_TILE_ENTRIES = 600;

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './config.js',
  './manifest.json',
  './icons/icon.svg',
  './js/db.js',
  './js/email-parser.js',
  './js/navigate.js',
  './js/app.js',
];

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
  } catch {}
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  const keep = new Set([CACHE_NAME, TILE_CACHE_NAME]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !keep.has(key))
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept Supabase API / Auth, Geocoding, or OSRM routing
  if (
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('data.geopf.fr') ||
    url.hostname.includes('project-osrm.org')
  ) {
    return;
  }

  // Automatic runtime cache-first for map vector/raster tiles, glyphs, sprites & styles (OpenFreeMap)
  if (url.hostname.includes('openfreemap.org')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(TILE_CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) {
          // Refresh style JSON quietly in background; tiles/glyphs/sprites are served directly from cache
          if (url.pathname.includes('/styles/')) {
            fetch(request)
              .then((res) => {
                if (res && res.ok) cache.put(request, res.clone());
              })
              .catch(() => {});
          }
          return cached;
        }
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone());
            trimCache(TILE_CACHE_NAME, MAX_TILE_ENTRIES);
          }
          return networkResponse;
        } catch {
          return new Response('', { status: 504, statusText: 'Tile Offline' });
        }
      })()
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  const isNavigationOrCode =
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css');

  // Network-First for HTML/CSS/JS so updates apply immediately when online
  if (isNavigationOrCode) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const networkResponse = await fetch(request, { cache: 'no-store' });
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone());
            if (request.mode === 'navigate') {
              cache.put('./index.html', networkResponse.clone());
            }
          }
          return networkResponse;
        } catch {
          const cached =
            (await cache.match(request)) ||
            (await cache.match('./index.html')) ||
            (await cache.match('./'));
          if (cached) return cached;
          return new Response('Offline', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        }
      })()
    );
    return;
  }

  // Cache-First with background refresh for static assets (icons, manifest)
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);

      const networkPromise = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      return cached || (await networkPromise) || new Response('Offline', { status: 503 });
    })()
  );
});
