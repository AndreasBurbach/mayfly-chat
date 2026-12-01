// Service Worker – nur für Benachrichtigungen.
//
// Android-Chrome kann Benachrichtigungen ausschließlich über einen Service Worker
// anzeigen. Dieser hier macht nichts weiter, als beim Klick auf eine
// Benachrichtigung den Chat-Tab nach vorne zu holen. Kein Caching, kein Push.
//
// Klassisches Skript (keine imports/exports), wird nach public/sw.js kompiliert.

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
