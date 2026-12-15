/* BSCH Clinics PWA v2 (2026-12-15, Ahmed approved offline shell):
 * Public pages only are cached so the installed app opens as a real app
 * offline: home, the six clinic pages, and the booking start page.
 * Network-first for pages (freshest online, cached copy offline).
 * NEVER cache API, staff, tracking, receipts, or any patient/booking data.
 * Booking itself stops offline: availability/submit need the network, and
 * no stale availability is ever shown as real (see booking page banner). */
const CACHE_PREFIX = 'bsch-clinic-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const CLINIC_SLUGS = ['echo', 'dentistry', 'neuro', 'gi', 'nutrition', 'audiology'];
const PUBLIC_PAGES = [
  '/',
  ...CLINIC_SLUGS.map((slug) => `/clinics/${slug}`),
  '/appointments/new',
];
const PRECACHE_URLS = ['/offline.html', '/pwa/icon-192.png', '/pwa/icon-512.png', ...PUBLIC_PAGES];
const PUBLIC_PAGE_SET = new Set(PUBLIC_PAGES);
const MAX_PRECACHE_ASSETS = 80;

function isPublicPage(pathname) {
  return PUBLIC_PAGE_SET.has(pathname);
}

function isSensitivePath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/staff') ||
    pathname.startsWith('/appointments/track') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/sw.js'
  );
}

// Precache a public page plus the hashed /_next/static assets its HTML
// references, so a first offline open renders fully (not just raw HTML).
async function precachePage(cache, pagePath) {
  const response = await fetch(pagePath, { credentials: 'same-origin' });
  if (!response.ok || response.type !== 'basic') return;
  const html = await response.clone().text();
  await cache.put(pagePath, response);
  const assetUrls = new Set();
  const pattern = /\/_next\/static\/[A-Za-z0-9_\-./%]+/g;
  let match;
  while ((match = pattern.exec(html)) !== null && assetUrls.size < MAX_PRECACHE_ASSETS) {
    assetUrls.add(match[0]);
  }
  await Promise.allSettled([...assetUrls].map(async (assetUrl) => {
    if (await cache.match(assetUrl)) return;
    const assetResponse = await fetch(assetUrl, { credentials: 'same-origin' });
    if (assetResponse.ok && assetResponse.type === 'basic') {
      await cache.put(assetUrl, assetResponse);
    }
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Static shell first; a single failed page must not fail the install.
    await Promise.allSettled([
      cache.addAll(['/offline.html', '/pwa/icon-192.png', '/pwa/icon-512.png']),
      ...PUBLIC_PAGES.map((pagePath) => precachePage(cache, pagePath)),
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isSensitivePath(url.pathname)) return;

  if (request.mode === 'navigate') {
    if (isPublicPage(url.pathname)) {
      // Network-first: freshest page online; cached copy (stored under the
      // bare pathname, never the query string) when offline.
      event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const response = await fetch(request);
          if (response.ok && response.type === 'basic') {
            await cache.put(url.pathname, response.clone());
          }
          return response;
        } catch {
          return (await cache.match(url.pathname))
            || (await caches.match('/offline.html'))
            || Response.error();
        }
      })());
      return;
    }
    // Any other page (tracking, receipts, staff, ...): network only,
    // offline card on failure. Never cached.
    event.respondWith(fetch(request).catch(async () => {
      const offline = await caches.match('/offline.html');
      return offline || Response.error();
    }));
    return;
  }

  // Public icons use network-first so a CMS/icon update is reflected promptly,
  // while a previously cached icon remains available offline.
  if (url.pathname.startsWith('/pwa/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
        return response;
      } catch {
        return (await cache.match(request)) || Response.error();
      }
    })());
    return;
  }

  // Hashed Next.js chunks are immutable public/static assets.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
        return response;
      } catch {
        return Response.error();
      }
    })());
    return;
  }

  // Same-origin public images (logos, clinic imagery): cache-first so the
  // offline shell looks like the real app. Cross-origin CMS images and
  // anything under /api/ are never cached.
  if (/\.(?:png|jpe?g|webp|svg|ico)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
        return response;
      } catch {
        return Response.error();
      }
    })());
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = typeof payload.title === 'string' ? payload.title.slice(0, 80) : 'عيادات مستشفى الأطفال التخصصي';
  const options = {
    body: typeof payload.body === 'string' ? payload.body.slice(0, 240) : 'لديكم إعلان جديد من المستشفى.',
    icon: '/pwa/icon-192.png',
    badge: '/pwa/icon-192.png',
    tag: 'bsch-hospital-announcement',
    renotify: false,
    data: { url: typeof payload.url === 'string' ? payload.url : '/' },
  };
  if (typeof payload.image === 'string') options.image = payload.image;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requested = event.notification.data && event.notification.data.url;
  let target = '/';
  try {
    const parsed = new URL(requested || '/', self.location.origin);
    if (parsed.origin === self.location.origin) target = parsed.pathname + parsed.search + parsed.hash;
  } catch { /* keep same-origin home as the safe destination */ }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) return existing.navigate(target).then(() => existing.focus());
    return self.clients.openWindow(target);
  }));
});
