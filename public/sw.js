const CACHE = 'hml-v3';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/icon.svg',
  '/icon-180.png', '/icon-192.png', '/icon-512.png',
  '/audio/ambience.ogg', '/audio/ghost-moan.mp3', '/audio/hit-bassy.mp3', '/audio/hit-high.mp3',
  '/art/manor.jpg', '/art/threshold.jpg', '/art/graveyard.jpg',
  '/art/study.jpg', '/art/health.jpg', '/art/money.jpg', '/art/other.jpg',
];

async function cacheShell() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  const index = await cache.match('/index.html');
  const html = await index.text();
  // Vite fingerprints the entry script and stylesheet on every production build.
  const bundles = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(([, url]) => url);
  await cache.addAll(bundles);
  await self.skipWaiting();
}

self.addEventListener('install', (e) => {
  e.waitUntil(cacheShell());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith('hml-') && key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if ((res.ok || res.type === 'opaque') && res.status !== 206) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((cache) => cache.put(e.request, copy)).catch(() => {}));
        }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE);
        return await cache.match(e.request)
          ?? (e.request.mode === 'navigate' ? await cache.match('/index.html') : null)
          ?? Response.error();
      })
  );
});
// Selecting a reminder notification focuses the app (or opens it) and asks it to open that reminder.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data?.id ?? e.notification.tag;
  e.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = windows.find((c) => new URL(c.url).origin === self.location.origin);
    if (client) {
      const focused = await client.focus().catch(() => client);
      (focused ?? client).postMessage({ type: 'hml-open-reminder', id });
      return;
    }
    await self.clients.openWindow(id ? `/?open=${encodeURIComponent(id)}` : '/');
  })());
});
