'use strict';

const scope = self.registration.scope;
const prefix = 'poptask-shell:' + scope + ':';
const cacheName = prefix + '221'; // 公開のたびにこの番号を1増やす
const shell = ['index.html', 'physics.html', 'physics-lab.js', 'ui.js', 'celebrations.js', 'calendar-history.js', 'calendar.js', 'bubble-physics.js', 'bottle-mail.js', 'bottle-mail.css', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']
  .map(path => new URL(path, scope).href);
const resources = new Set(shell);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => {
    return cache.addAll(shell.map(url => new Request(url, { cache: 'no-store' })));
  }).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  url.search = '';
  const isStartPage = request.mode === 'navigate' && (url.href === scope || url.href === shell[0]);
  const key = isStartPage ? shell[0] : url.href;
  if (!resources.has(key)) return;

  event.respondWith((async () => {
    return (await caches.match(key, {cacheName})) || fetch(request, {cache:'no-store'});
  })());
});

self.addEventListener('periodicsync', event => {
  if (event.tag !== 'reset-badge' || !self.navigator.setAppBadge) return;
  event.waitUntil((async () => {
    const cache = await caches.open('poptask-reset:' + scope);
    const key = new URL('reset-badge', scope).href;
    const response = await cache.match(key);
    if (!response) return;
    const saved = await response.json();
    const schedule = Array.isArray(saved) ? saved : [saved];
    const latest = schedule.filter(entry => entry.at <= Date.now()).pop();
    if (latest) await self.navigator.setAppBadge(latest.count);
  })());
});
