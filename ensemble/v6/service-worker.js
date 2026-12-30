/* global self, caches, crypto, fetch, URL, Response */
const scope = self.registration.scope;
const entry = new URL('index.html', scope).href;
const assets = new URL('assets/', scope).href;
// The workflow that publishes the site writes the SHA-256 digest of each SoundFont bank here.
const bankDigests = new URL('soundfonts.sha256', scope).href;
// The command Reload page removes all files from this cache, but not the banks.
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
  const saved = await cache.keys();
  await Promise.all(
    saved
      .filter(({ url }) => url.startsWith(assets) && !used.includes(url))
      .map((request) => cache.delete(request)),
  );
}

async function savedResponse(key, ignoreSearch = false) {
  const saved = await caches
    .match(key, { cacheName, ignoreSearch, ignoreVary: true })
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
    return savedResponse(entry);
  }
}

async function openAsset(request) {
  const saved = await caches
    .match(request, { cacheName, ignoreVary: true })
    .catch(() => undefined);
  return saved ?? fetch(request);
}

async function openResource(request) {
  try {
    const response = await download(request);
    try {
      await (await caches.open(cacheName)).put(request, response.clone());
    } catch (error) {
      reportUnsaved(error);
    }
    return response;
  } catch {
    return savedResponse(request);
  }
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

// A bank keeps its digest in its saved address, and the older version goes away.
async function saveBank(url, digest, bytes) {
  const cache = await caches.open(cacheName);
  const older = await cache.keys(url, { ignoreSearch: true });
  const address = `${url}?${digest}`;
  await cache.put(address, new Response(bytes));
  await Promise.all(
    older
      .filter((request) => request.url !== address)
      .map((request) => cache.delete(request)),
  );
}

// Each publication gives a bank a new date, also when its bytes are the same. The banks are
// large, so only another digest downloads one again.
async function openBank({ url }) {
  const list = await openResource(bankDigests);
  const lines = list.ok ? (await list.text()).split('\n') : [];
  const digest = lines
    .map((line) => line.split(/\s+/))
    .find(([, name]) => new URL(name, scope).href === url)?.[0];
  const saved = await savedResponse(digest ? `${url}?${digest}` : url, !digest);
  if (saved.ok) return saved;
  try {
    const bytes = await (await download(url)).arrayBuffer();
    // Shortly after a publication, the server can still give the older bank.
    if ((await sha256(bytes)) === digest)
      await saveBank(url, digest, bytes).catch(reportUnsaved);
    return new Response(bytes);
  } catch {
    return savedResponse(url, true);
  }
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
  else if (url.href.startsWith(scope) && url.pathname.endsWith('.sf2'))
    event.respondWith(openBank(request));
  else if (request.destination === '') event.respondWith(openResource(request));
});
