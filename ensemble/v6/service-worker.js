/* global self, caches, fetch, URL, Response */
const scope = self.registration.scope;
const entry = new URL('index.html', scope).href;
const assets = new URL('assets/', scope).href;
// The command Reload page removes this cache. App keeps the SoundFonts, in the database.
const cacheName = `ensemble:${scope}`;

// `no-cache` asks the server whether the file changed, and downloads it only then.
async function download(request, cache = 'no-cache') {
  const response = await fetch(request, { cache });
  if (response.status !== 200) throw new Error('Unsuccessful network response');
  return response;
}

// The build gives each asset a name with a content hash, so a saved asset never changes.
async function saveVersion(page) {
  const cache = await caches.open(cacheName);
  const html = await page.clone().text();
  const used = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map(
    ([, path]) => new URL(path, scope).href,
  );
  await Promise.all(
    used.map(async (url) => {
      if (!(await cache.match(url, { ignoreVary: true })))
        await cache.put(url, await download(url, 'default'));
    }),
  );
  // The page follows its assets, so the saved version is always complete.
  await cache.put(entry, page);
  // Only this version stays.
  const saved = await cache.keys();
  await Promise.all(
    saved
      .filter(({ url }) => url !== entry && !used.includes(url))
      .map((request) => cache.delete(request)),
  );
}

async function savedPage() {
  const saved = await caches
    .match(entry, { cacheName, ignoreVary: true })
    .catch(() => undefined);
  return (
    saved ?? new Response('Resource is not available offline.', { status: 503 })
  );
}

function reportUnsaved(error) {
  console.warn('Could not save offline resource', error);
}

async function openPage(event) {
  try {
    const page = await download(entry);
    event.waitUntil(saveVersion(page.clone()).catch(reportUnsaved));
    return page;
  } catch {
    return savedPage();
  }
}

async function openAsset(request) {
  const saved = await caches
    .match(request, { cacheName, ignoreVary: true })
    .catch(() => undefined);
  return saved ?? fetch(request);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await saveVersion(await download(entry));
      await self.skipWaiting();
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
    event.respondWith(openPage(event));
  else if (url.href.startsWith(assets)) event.respondWith(openAsset(request));
});
