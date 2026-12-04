'use strict';

const PREFIX = 'cet4-study-';
const REVISION = 'shortcut-1';
const CACHE = `${PREFIX}20261203-${REVISION}`;
const FILES = ['index.html', 'study.css', 'content.js', 'group-practice.js', 'group-answers.js', 'group-view.js', 'cet-levels.js', 'words.js', 'study.js'];
const localFiles = new Set(FILES.map(path => new URL(path, self.location.href).href));
const index = new URL('index.html', self.location.href).href;
const dictionary = new URL('dictionary/', self.location.href);

async function cachedDictionary(request, url) {
  const cache = await caches.open(CACHE);
  const previous = await cache.match(url);
  if (previous) return previous;
  const response = await fetch(request);
  if (response.ok) {
    try { await cache.put(url, response.clone()); }
    catch { /* Lookups still work when the browser's cache is full. */ }
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...localFiles])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const asset = new URL(request.url);
  if (request.method !== 'GET' || asset.origin !== self.location.origin) return;
  const requested = asset.searchParams.get('v');
  if (request.mode !== 'navigate' && requested && requested !== REVISION) return;
  asset.search = '';
  if (request.mode === 'navigate') {
    const target = localFiles.has(asset.href) ? asset.href : index;
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match(target))));
  } else if (asset.href.startsWith(dictionary.href) && /^[a-z]{1,2}\.json$/.test(asset.href.slice(dictionary.href.length))) {
    event.respondWith(cachedDictionary(request, asset.href));
  } else if (localFiles.has(asset.href)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(asset.href)).then(cached => cached || fetch(request)));
  }
});
