// Recall service worker — makes the app installable + usable offline.
// Strategy (deliberately conservative to avoid stale-content traps):
//   - /api/*, /summary, /health, /reload : never touched — always live network
//   - navigations + /decks.json          : network-first, fall back to cache offline
//   - static assets (js, icons, manifest) : cache-first (they're versioned by deploy)
//   - /media/*                            : cache-first (immutable files)
// Progress itself lives in localStorage + syncs when online, so offline study works.
const CACHE = 'recall-v2';
const SHELL = ['/', '/decks.json', '/fsrs.js', '/manifest.webmanifest', '/favicon.png', '/icon-180.png', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
    return res;
  } catch {
    const cached = await caches.match(req);
    return cached || caches.match('/');
  }
}

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // live-only endpoints — let them hit the network untouched
  if (url.pathname.startsWith('/api') || ['/summary', '/health', '/reload'].includes(url.pathname)) return;

  if (request.mode === 'navigate' || url.pathname === '/decks.json') {
    e.respondWith(networkFirst(request));
  } else {
    e.respondWith(cacheFirst(request));
  }
});
