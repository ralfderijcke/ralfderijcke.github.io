/**
 * @file The service worker. It opens the app without internet, and keeps the notification of the workout visible, also
 * when the page is closed. The app closes the notification when the workout stops.
 * @theory Service worker life cycle: The browser stops and starts this script when it wants. It therefore keeps no data
 * in variables.
 * @theory Network first: Each time the app opens, it first gets the newest version. The saved version is for a missing or
 * slow connection.
 */

// Other apps on this origin can have their own caches. Use only this one.
const CACHE = 'workout';
const MAX_WAIT_MS = 3000;

self.addEventListener('install', event => event.waitUntil(update().then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  if (event.request.mode === 'navigate') {
    const updated = update().catch(() => {});
    // An update that takes too long continues, and is ready for the next time.
    event.waitUntil(updated);
    event.respondWith(openPage(event.request, updated));
  } else if (event.request.method === 'GET') {
    event.respondWith(findFile(event.request));
  }
});

self.addEventListener('notificationclick', event => event.waitUntil(openApp()));

// Only the user causes this event, and not the app. So the workout is still active: show the notification again.
self.addEventListener('notificationclose', event => {
  const { title, body, tag } = event.notification;
  event.waitUntil(self.registration.showNotification(title, { body, tag, silent: true }));
});

// The app has one page, so each address gives that page.
async function openPage(request, updated) {
  await Promise.race([updated, new Promise(resolve => setTimeout(resolve, MAX_WAIT_MS))]);
  const cache = await caches.open(CACHE);
  return await cache.match(self.registration.scope) ?? fetch(request);
}

async function findFile(request) {
  const cache = await caches.open(CACHE);
  // A server can send `Vary: Origin`. The browser then does not find the file of a script without `ignoreVary`.
  return await cache.match(request, { ignoreVary: true }) ?? fetch(request);
}

// Saves the newest version. It saves nothing when one file fails, so the saved version is always complete.
async function update() {
  const { scope } = self.registration;
  const cache = await caches.open(CACHE);
  await removeOldFiles(cache, scope);

  const page = await download(scope);
  const urls = findUrls(await page.clone().text(), scope);
  const files = await Promise.all(urls.map(download));
  await Promise.all(files.map((file, index) => cache.put(urls[index], file)));
  // The page is last, because it decides which files belong to the version.
  await cache.put(scope, page);
}

// Removes the files that the saved page does not use. An update does this at the start and not at the end, because an
// older page can still be loading its files at the end.
async function removeOldFiles(cache, scope) {
  const page = await cache.match(scope);
  if (!page) return;
  const used = [scope, ...findUrls(await page.text(), scope)];
  const saved = await cache.keys();
  await Promise.all(saved.filter(({ url }) => !used.includes(url)).map(request => cache.delete(request)));
}

// `no-cache` asks the server whether the file changed. Otherwise the browser can use an older copy of its own.
async function download(url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

// The build writes the address of each file in the page, such as `href="./icon.svg"`.
function findUrls(html, scope) {
  return [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map(([, path]) => new URL(path, scope).href);
}

// Shows the window of the app, or opens a new one.
async function openApp() {
  const { scope } = self.registration;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // Other apps can share this origin, so only a window within the scope is this app.
  const app = windows.find(client => client.url.startsWith(scope));
  if (app) await app.focus();
  else await self.clients.openWindow(scope);
}
