import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CANONICAL_SITE_URL, resolveSiteUrl } from './siteUrl.ts';
import { OG_IMAGE_URL, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT } from './ogImage.ts';
import { OG_IMAGE_BASE64 } from './ogImageData.ts';

// Open Graph completion, 2026-12-05 (Ahmed approved «ارفعها وحدّث
// الإعدادات» 21:33 EET).
//
// Background: the WhatsApp link preview showed no image/description/site
// name even though og:title/og:description/og:image were all live and
// correct — the cause was Meta/WhatsApp's stale cache, refreshed via the
// Sharing Debugger ("Scrape Again" succeeded 21:29 EET). The debugger
// then warned about the only missing properties: og:url, og:type and
// fb:app_id (fb:app_id needs a Meta app — intentionally not added), plus
// no og:image:width/height — the CMS og image was the 338×324 circular
// logo, so the preview thumbnail was small.
//
// The fixes pinned here:
//  1. A new 1200×630 OG image (og-image-1200x630.jpg, teal brand
//     background + circular logo + hospital name/tagline), uploaded to
//     Supabase and set as the CMS og_image_url (website_settings
//     id='default'), verified live: the homepage og:image is that URL.
//  2. og:url (www canonical), og:type 'website', and og:image declared
//     as an object with width 1200 / height 630 / alt — the numbers the
//     Sharing Debugger and WhatsApp trust.
//
// If the CMS og image ever changes size, the width/height in
// app/page.tsx MUST be updated to match.

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('OG 1: og:url is the www canonical, from the same helper as canonical', () => {
  // The CMS canonical_url is the apex (or www) — resolveSiteUrl()
  // normalises either to the www canonical Google selected.
  assert.equal(resolveSiteUrl('https://bsch-clinic.com'), 'https://www.bsch-clinic.com');
  assert.equal(resolveSiteUrl('https://www.bsch-clinic.com'), 'https://www.bsch-clinic.com');
  assert.equal(CANONICAL_SITE_URL, 'https://www.bsch-clinic.com');
  const page = read('app/page.tsx');
  assert.ok(
    page.includes('url: resolveSiteUrl(settings.canonical_url)'),
    'openGraph.url must go through resolveSiteUrl() like the canonical',
  );
});

test('OG 2: og:type is website', () => {
  const page = read('app/page.tsx');
  const og = page.slice(page.indexOf('openGraph: {'), page.indexOf('alternates: {'));
  assert.ok(og.includes("type: 'website'"), 'openGraph.type must be website');
});

test('OG 3: og:image is the own-domain image declared at 1200×630 with an alt', () => {
  const page = read('app/page.tsx');
  const og = page.slice(page.indexOf('openGraph: {'), page.indexOf('alternates: {'));
  // Must be an object with dimensions — a bare URL string declares no
  // width/height, which is exactly what the debugger complained about.
  assert.ok(!og.includes('images: [settings.og_image_url'), 'og:image must not be a bare URL string');
  // 2026-12-15 (Ahmed approved): the same 1200×630 file is served from
  // the site's own domain — the Supabase-hosted CMS URL was slow
  // enough that WhatsApp previews often never appeared.
  assert.ok(og.includes('url: OG_IMAGE_URL,'), 'og:image url must be the own-domain OG image');
  assert.ok(og.includes('width: OG_IMAGE_WIDTH,'), 'og:image width must use the shared constant');
  assert.ok(og.includes('height: OG_IMAGE_HEIGHT,'), 'og:image height must use the shared constant');
  assert.equal(OG_IMAGE_URL, 'https://www.bsch-clinic.com/og-image.jpg');
  assert.equal(OG_IMAGE_WIDTH, 1200);
  assert.equal(OG_IMAGE_HEIGHT, 630);
  assert.ok(og.includes('alt: settings.meta_title,'), 'og:image alt must be the page title');
});

test('OG 4: the declared size matches the real og image', () => {
  // The live CMS og image is the 1200×630 file uploaded 2026-12-05
  // (og-image-1200x630.jpg in the public-cms-assets bucket). The
  // numbers in app/page.tsx must track that file — if it changes, the
  // comment in page.tsx says so, and this test names the file so a
  // future change cannot silently drift.
  const page = read('app/page.tsx');
  assert.ok(page.includes('og-image-1200x630.jpg'), 'page.tsx must name the 1200×630 CMS og image file');
  assert.ok(page.includes('1200×630'), 'page.tsx must record the CMS og image size');
});

test('OG 5: title, description, canonical and icons are untouched', () => {
  const page = read('app/page.tsx');
  const og = page.slice(page.indexOf('openGraph: {'), page.indexOf('alternates: {'));
  assert.ok(og.includes('title: settings.meta_title,'), 'og:title must stay the CMS meta title');
  assert.ok(og.includes('description: settings.meta_description,'), 'og:description must stay the CMS meta description');
  assert.ok(
    page.includes('canonical: resolveSiteUrl(settings.canonical_url)'),
    'homepage canonical must stay the CMS value normalised to www',
  );
  // The 512x512 full-logo home-screen icon (PR #29) must not be
  // disturbed by this metadata change.
  assert.ok(
    page.includes("apple: [{ url: '/pwa/apple-touch-icon.png', sizes: '512x512', type: 'image/png' }]"),
    'apple-touch-icon must stay the 512x512 full-logo icon',
  );
});

test('OG 6: clinic pages and layout carry the preview image too', () => {
  // 2026-12-15: the six clinic pages had no og:image at all, so shared
  // clinic links showed as bare URLs on WhatsApp.
  const clinic = read('app/clinics/[slug]/page.tsx');
  assert.ok(clinic.includes('images: ['), 'clinic openGraph must declare images');
  assert.ok(clinic.includes('url: OG_IMAGE_URL'), 'clinic og:image must be the own-domain image');
  assert.ok(clinic.includes("card: 'summary_large_image'"), 'clinic twitter card must be large image');
  const layout = read('app/layout.tsx');
  assert.ok(layout.includes('url: OG_IMAGE_URL'), 'layout og:image must be the own-domain image');
  assert.ok(layout.includes('images: [OG_IMAGE_URL]'), 'layout twitter image must be the own-domain image');
  const page = read('app/page.tsx');
  assert.ok(page.includes('images: [OG_IMAGE_URL]'), 'homepage twitter image must be the own-domain image');
});

test('OG 7: embedded preview image is the real 1200×630 JPEG', () => {
  const bytes = Buffer.from(OG_IMAGE_BASE64, 'base64');
  // JPEG magic + the exact size of og-image-1200x630.jpg.
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes[1], 0xd8);
  assert.equal(bytes.length, 76384);
  const route = read('app/og-image.jpg/route.ts');
  assert.ok(route.includes("'Content-Type': 'image/jpeg'"), 'route must serve JPEG');
  assert.ok(route.includes('immutable'), 'route must cache immutably');
});
