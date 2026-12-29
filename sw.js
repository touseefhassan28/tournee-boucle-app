const CACHE_NAME = 'tournee-phase2-v10';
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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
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

  // Never intercept Supabase API / Auth, Geocoding, OSRM routing, or live vector tiles
  if (
    url.hostname.includes('supabase.co') ||
    url.hostname.includes('data.geopf.fr') ||
    url.hostname.includes('openfreemap.org') ||
    url.hostname.includes('project-osrm.org')
  ) {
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

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const networkResponse = await networkPromise;
      if (networkResponse) return networkResponse;

      return new Response('Offline', {
        status: 503,
        headers: { 'Content-Type': 'text/plain' },
      });
    })()
  );
});
