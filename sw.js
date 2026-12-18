import { VERSION, SHELL, ruleFor } from './src/shell.js';

const scopeUrl = new URL(self.registration.scope);
const scopePath = scopeUrl.pathname.replace(/^\/+|\/+$/g, '').replace(/[^a-z0-9]+/gi, '-') || 'root';
const SHELL_CACHE = `nazar-shell-${VERSION}-${scopePath}`;
const PINNED_CACHE = 'nazar-pinned-1';
const shellUrls = SHELL.map(path => new URL(path, self.registration.scope).href);
const indexUrl = new URL('index.html', self.registration.scope).href;

async function cacheFresh(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const index = await cache.match(indexUrl);
      if (index) return index;
    }
    throw error;
  }
}

async function cachePinned(request) {
  const cache = await caches.open(PINNED_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(shellUrls);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const suffix = `-${scopePath}`;
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith('nazar-shell-') && name.endsWith(suffix) && name !== SHELL_CACHE)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const rule = ruleFor(event.request.url, self.registration.scope, event.request.method, event.request.headers);
  if (rule === 'fresh') event.respondWith(cacheFresh(event.request));
  else if (rule === 'pinned') event.respondWith(cachePinned(event.request));
});
