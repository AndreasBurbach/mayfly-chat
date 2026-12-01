// Service worker – for notifications only.
//
// Chrome on Android can only show notifications through a service worker.
// This one does nothing more than bring the chat tab to the front when a
// notification is clicked. No caching, no push.
//
// Classic script (no imports/exports), compiled to public/sw.js.

const sw = self as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', () => {
  void sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(sw.clients.claim());
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows[0];
      if (existing) await existing.focus();
      else await sw.clients.openWindow('./');
    })(),
  );
});
