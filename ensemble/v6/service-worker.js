/* global self, caches, fetch, URL, Response */
const scope = self.registration.scope;
const entry = new URL('index.html', scope).href;
const cacheName = `ensemble:${scope}`;

async function fresh(request) {
  const response = await fetch(request, { cache: 'no-store' });
  if (response.status !== 200) throw new Error('Unsuccessful network response');
  return response;
}

async function networkFirst(request, key) {
  try {
    const response = await fresh(request);
    try {
      await (await caches.open(cacheName)).put(key, response.clone());
    } catch (error) {
      console.warn('Could not save offline resource', error);
    }
    return response;
  } catch {
    return (
      (await caches.match(key, { cacheName }).catch(() => undefined)) ??
      new Response('Resource is not available offline.', { status: 503 })
    );
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      if (!(await cache.match(entry)))
        await cache.put(entry, await fresh(entry));
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (
    request.mode === 'navigate' &&
    [scope, entry].includes(url.origin + url.pathname)
  )
    event.respondWith(networkFirst(entry, entry));
  else if (request.destination === '')
    event.respondWith(networkFirst(request, request));
});
