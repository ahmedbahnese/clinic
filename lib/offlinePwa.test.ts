import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Offline shell v3, 2026-12-15 (Ahmed approved «نفّذ التخزين الأوفلاين»).
//
// The installed app must open as a real app offline: home, the six clinic
// pages, and the booking start page are precached (network-first), while
// booking stops at day selection with a clear needs-internet message.
// Hard rules pinned here: API, staff, tracking, receipts, and any
// patient/booking data are NEVER cached; pages are stored under the bare
// pathname (never the query string); old caches are deleted on activate.

const root = process.cwd();
const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
const bookingPage = fs.readFileSync(
  path.join(root, 'app/appointments/new/page.tsx'),
  'utf8',
);

test('service worker is v3 and precaches only the public shell pages', () => {
  assert.match(sw, /CACHE_PREFIX\}v3/);
  for (const slug of ['echo', 'dentistry', 'neuro', 'gi', 'nutrition', 'audiology']) {
    assert.ok(sw.includes(`'${slug}'`), `clinic slug ${slug} precached`);
  }
  assert.ok(sw.includes("'/appointments/new'"), 'booking start page precached');
  assert.ok(sw.includes("'/offline.html'"), 'offline card kept as fallback');
});

test('sensitive paths are excluded from caching', () => {
  assert.ok(sw.includes("pathname.startsWith('/api/')"), 'API never cached');
  assert.ok(sw.includes("pathname.startsWith('/staff')"), 'staff never cached');
  assert.ok(
    sw.includes("pathname.startsWith('/appointments/track')"),
    'tracking/receipts never cached',
  );
  assert.ok(sw.includes('url.origin !== self.location.origin'), 'cross-origin never cached');
  assert.ok(sw.includes("request.method !== 'GET'"), 'non-GET never cached');
});

test('public pages are network-first and stored without query string', () => {
  assert.ok(sw.includes('cache.put(url.pathname'), 'stored under bare pathname');
  assert.ok(sw.includes('cache.match(url.pathname)'), 'offline fallback by pathname');
});

test('old caches are deleted on activate', () => {
  assert.ok(sw.includes('key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME'));
  assert.ok(sw.includes('caches.delete(key)'));
});

test('booking page stops offline with a clear message and disabled submit', () => {
  assert.ok(bookingPage.includes('محتاج إنترنت لإتمام الحجز'));
  assert.ok(bookingPage.includes('disabled={submitting || isOffline'));
  assert.ok(bookingPage.includes('if (!navigator.onLine)'));
});

test('public page images are precached and served offline (optimizer URLs)', () => {
  // CMS images come through /_next/image?url=<supabase>; v2 never matched
  // them, so home/booking opened offline without images (Ahmed 2026-12-15).
  assert.ok(sw.includes("url.pathname === '/_next/image'"), 'optimizer images handled');
  assert.ok(sw.includes('MAX_PRECACHE_IMAGES'), 'image precache capped');
  assert.ok(sw.includes("keyUrl.searchParams.get('url') === source"), 'any cached width variant serves offline');
});

test('tracking/staff offline lands on in-app no-connection page', () => {
  const offline = fs.readFileSync(path.join(root, 'public/offline.html'), 'utf8');
  assert.ok(sw.includes("request.headers.get('RSC')"), 'client-side navigation handled offline');
  assert.ok(offline.includes('/logo-main.png'), 'app logo in offline shell');
  assert.ok(offline.includes('حجز موعد') && offline.includes('متابعة حجز'), 'app navigation in offline shell');
  assert.ok(offline.includes('لا يوجد اتصال بالإنترنت'), 'clear no-connection message');
  assert.ok(sw.includes("'/logo-main.png'"), 'logo precached for offline shell');
});
