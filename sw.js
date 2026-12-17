const CACHE = 'capital-v52';

const FILES = [
  './',
  './index.html',
  './style.css?v=52',
  './app.js?v=51',
  './daily-refresh.js',
  './auth.js?v=43',
  './manifest.json?v=43',
  './capittal-brote-verde.png',
  './capittal-inicio-blanco-180.png?v=43',
  './capittal-icono-blanco-512.png',
  './capittal-brote-transparente.png',
  './bank-bapro-pampa.png',
  './bank-bbva.png',
  './bank-ciudad.png',
  './bank-comafi.png',
  './bank-galicia.png',
  './bank-icbc.png',

  './bank-macro.png',
  './bank-nacion.png',
  './bank-patagonia.png',
  './bank-provincia.png',
  './bank-santander.png',
  './bank-supervielle.png',
  './logo-tt.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);

    await cache.addAll(
      FILES.map(url => new Request(url, {
        cache: 'reload'
      }))
    );

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();

    await Promise.all(
      keys
        .filter(key =>
          key.startsWith('capital-') &&
          key !== CACHE
        )
        .map(key => caches.delete(key))
    );

    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);

    try {
      const response = await fetch(request);

      if (response.ok) {
        await cache.put(request, response.clone());
        return response;
      }

      return await cache.match(request) || response;

    } catch (error) {
      const cached = await cache.match(request);

      if (cached) return cached;

      if (request.mode === 'navigate') {
        const home = await cache.match('./index.html');
        if (home) return home;
      }

      return new Response('Sin conexión', {
        status: 503
      });
    }
  })());
});
