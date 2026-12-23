// SERVICE WORKER: a helper that keeps a copy of the app's files on the phone,
// so the app opens without internet. It never touches your journal entries.

// Change this number every time you publish. That's how phones know there's an update.
const VERSION = 2;

const PREFIX = 'mood-journal-';
const CACHE = PREFIX + VERSION;
const FILES = [
  './', 'style.css', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/account.js', 'js/app.js', 'js/backup.js', 'js/bell.js', 'js/calendar.js', 'js/charts.js', 'js/cloud.js', 'js/files.js', 'js/helpers.js',
  'js/meditate.js', 'js/reminders.js', 'js/secret.js', 'js/settings.js', 'js/stats.js', 'js/storage.js', 'js/sync.js',
];

// New version: fetch every file. If even one fails, the old version stays in use.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

// Once the new version is ready, tidy away older copies of this app.
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Use the saved copy first, and the internet only for anything not saved.
self.addEventListener('fetch', (event) => {
  // Leave conversations with the cloud alone: only this app's own files are ever kept.
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(event.request, { ignoreSearch: true })) ?? fetch(event.request);
  })());
});
