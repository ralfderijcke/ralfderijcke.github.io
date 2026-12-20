// Service worker: immediate activation and same-origin notification click handling.

// Activate updated worker immediately without waiting for existing clients to close.
self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

// Claim open clients immediately so notifications and fetches use the active worker.
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

// Dismiss the notification and focus or open a matching same-origin window.
self.addEventListener('notificationclick', event => {
  event.notification.close();

  const targetUrl = resolveSameOriginUrl(event.notification.data?.url);
  event.waitUntil(focusOrOpenWindow(targetUrl));
});

// Normalize notification target URLs and reject cross-origin destinations.
function resolveSameOriginUrl(rawUrl) {
  const fallbackUrl = self.registration?.scope ?? self.location.origin;

  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return fallbackUrl;
  }

  try {
    const parsedUrl = new URL(rawUrl, fallbackUrl);
    return parsedUrl.origin === self.location.origin ? parsedUrl.href : fallbackUrl;
  } catch {
    return fallbackUrl;
  }
}

// Reuse an existing window client when possible, otherwise open a new window.
async function focusOrOpenWindow(targetUrl) {
  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true
  });

  // Prefer an exact URL match to avoid unnecessary navigation.
  const exactClient = clients.find(client => client.url === targetUrl);
  if (exactClient) {
    return exactClient.focus();
  }

  // Reuse any same-origin window and navigate only when the target differs.
  const sameOriginClient = clients.find(client => {
    try {
      return new URL(client.url).origin === self.location.origin;
    } catch {
      return false;
    }
  });

  if (sameOriginClient) {
    await sameOriginClient.focus();

    if (typeof sameOriginClient.navigate === 'function' && sameOriginClient.url !== targetUrl) {
      try {
        return await sameOriginClient.navigate(targetUrl);
      } catch {
        return sameOriginClient;
      }
    }

    return sameOriginClient;
  }

  return self.clients.openWindow(targetUrl);
}
