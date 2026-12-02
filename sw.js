'use strict';

const PREFIX = 'cet4-study-';
const CACHE = `${PREFIX}20261202-share-1`;
const FILES = ['index.html', 'style.css', 'content.js', 'app.js', 'offline.html'];
const localFiles = new Set(FILES.map(path => new URL(path, self.location.href).href));
const index = new URL('index.html', self.location.href).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...localFiles])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    const target = localFiles.has(request.url) ? request.url : index;
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match(target))));
  } else if (localFiles.has(request.url)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(request)).then(cached => cached || fetch(request)));
  }
});
