self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', event => {
  const url = event.notification.data.url;

  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });
    const tab = tabs.find(client => client.url === url);
    if (tab) return tab.focus();
    return self.clients.openWindow(url);
  })());
});
