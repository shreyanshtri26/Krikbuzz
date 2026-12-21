/// <reference lib="webworker" />
const sw = self as unknown as ServiceWorkerGlobalScope;

const APP_CACHE = 'krikbuzz-shell-v1';
const DATA_CACHE = 'krikbuzz-data-v1';
const SHELL_ASSETS = ['/', '/index.html', '/favicon.svg', '/manifest.webmanifest', '/images/hero-stadium.jpg'];

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {})),
  );
  sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== DATA_CACHE)
          .map((k) => caches.delete(k)),
      ),
    ),
  );
  sw.clients.claim();
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Stale-while-revalidate for match scoreboard & balls (offline PWA scorecard)
  if (
    url.pathname.startsWith('/api/matches') &&
    (url.pathname.endsWith('/balls') ||
      url.pathname.endsWith('/scorecard') ||
      url.pathname === '/api/matches')
  ) {
    event.respondWith(
      caches.open(DATA_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => cached ?? Response.error());
        return cached ?? networkPromise;
      }),
    );
    return;
  }

  // Cache-first for static shell assets
  if (url.origin === sw.location.origin && !url.pathname.startsWith('/api/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((res) => {
            if (res.ok && (request.destination === 'script' || request.destination === 'style' || request.destination === 'image')) {
              const copy = res.clone();
              caches.open(APP_CACHE).then((cache) => cache.put(request, copy));
            }
            return res;
          }),
      ),
    );
  }
});

sw.addEventListener('push', (event) => {
  const data = event.data?.json() as { title?: string; body?: string } | undefined;
  event.waitUntil(
    sw.registration.showNotification(data?.title ?? 'WICKET! Krikbuzz Live', {
      body: data?.body ?? 'A wicket just fell — tap to follow live.',
      icon: '/images/hero-stadium.jpg',
    }),
  );
});

export {};
