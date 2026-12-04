import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isCarouselImageOptimizable, CAROUSEL_OPTIMIZABLE_HOSTS } from './carouselImage.ts';
import { cmsService, DEFAULT_WEBSITE_SETTINGS, DEFAULT_HOMEPAGE_SECTIONS, DEFAULT_NAV_ITEMS } from '../services/cmsService.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const bytes = (p: string) => fs.readFileSync(path.join(root, p));
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');

function pngSize(buf: Buffer): { width: number; height: number } {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

// ---------------------------------------------------------------------------
// Fix 1 — favicon/icon: same artwork, efficiently encoded (2026-12-04).
// The four files were byte-identical 170,723-byte RGBA PNGs of the 330x330
// logo lockup. The site already ships the SAME artwork as a paletted PNG
// (public/logo-main.png, 19,122 B — verified: re-quantizing the RGBA
// original with PIL FASTOCTREE-256 reproduces logo-main.png byte for
// byte). The four files are now that exact encoding: same artwork, same
// 330x330 size, 9x smaller. The iPhone home-screen icon is a different
// file (public/pwa/apple-touch-icon.png, 512x512 full logo) and must NOT
// change here — Ahmed approved that artwork separately (PR #29).
// ---------------------------------------------------------------------------

const LOGO_MAIN = bytes('public/logo-main.png');
const FAVICON_FILES = ['app/favicon.ico', 'app/icon.png', 'public/favicon.ico', 'public/icon.png'];

test('PerfTop3 F1-1: all four favicon/icon files are the same efficiently-encoded artwork', () => {
  assert.equal(LOGO_MAIN.length, 19122, 'logo-main.png must still be the 19,122-byte paletted encoding');
  assert.deepEqual(pngSize(LOGO_MAIN), { width: 330, height: 330 }, 'logo artwork is 330x330');
  for (const file of FAVICON_FILES) {
    const buf = bytes(file);
    assert.equal(buf.length, 19122, `${file} must be 19,122 bytes, was ${buf.length}`);
    assert.equal(md5(buf), md5(LOGO_MAIN), `${file} must be byte-identical to public/logo-main.png`);
    assert.deepEqual(pngSize(buf), { width: 330, height: 330 }, `${file} must stay 330x330`);
  }
});

test('PerfTop3 F1-2: the iPhone home-screen icon is untouched by the favicon swap', () => {
  const touch = bytes('public/pwa/apple-touch-icon.png');
  assert.deepEqual(pngSize(touch), { width: 512, height: 512 }, 'apple-touch-icon must stay 512x512');
  assert.notEqual(md5(touch), md5(LOGO_MAIN), 'apple-touch-icon must be the full logo, not the favicon file');
  // PWA compression (2026-12-04, Ahmed approved): the same 512x512 full-logo
  // picture, palette-quantized — 290,649 → 127,564 B, visually identical.
  // lib/pwaCompress.test.ts pins the ceiling; this pins the exact file.
  assert.equal(touch.length, 127564, 'apple-touch-icon must be the compressed 127,564-byte file');
  // Layout + homepage still declare the same icon URLs (only the file
  // bytes changed, never the artwork or the declarations).
  assert.match(read('app/layout.tsx'), /url:\s*'\/icon\.png',\s*type:\s*'image\/png'/);
  assert.match(read('app/layout.tsx'), /url:\s*'\/favicon\.ico'/);
  assert.match(read('app/layout.tsx'), /apple:\s*\[\s*\{\s*url:\s*'\/pwa\/apple-touch-icon\.png',\s*sizes:\s*'512x512'/);
});

// ---------------------------------------------------------------------------
// Fix 2 — carousel images through the Next.js optimizer (2026-12-04).
// The public carousel rendered every slide `unoptimized`, so the browser
// downloaded the full-size Supabase originals (359,010 B + 147,322 B =
// 506 KB) on every cold homepage load. The optimizer is proven on this
// site and next.config.ts already allows the Supabase host, so optimizable
// URLs now go through /_next/image. The CMS image field is free text, so
// any other host keeps `unoptimized` exactly as before instead of 400ing.
// ---------------------------------------------------------------------------

const SUPABASE_IMG =
  'https://xqgjggvydcheqpjmrmgq.supabase.co/storage/v1/object/public/public-cms-assets/uploads/1793913089989_502DD77E-616E-45DC-9DBF-F57ECA.png';

test('PerfTop3 F2-1: optimizer allowlist classifies carousel URLs', () => {
  assert.equal(isCarouselImageOptimizable(SUPABASE_IMG), true, 'live Supabase slide must optimize');
  assert.equal(
    isCarouselImageOptimizable('https://xqgjggvydcheqpjmrmgq.supabase.co/storage/v1/object/public/public-cms-assets/uploads/x.jpeg'),
    true,
    'any Supabase storage path must optimize',
  );
  assert.equal(
    isCarouselImageOptimizable('https://XQGJGGVYDCHEQPJMRMGQ.SUPABASE.CO/storage/v1/object/public/x.png'),
    true,
    'host match must be case-insensitive',
  );
  assert.equal(isCarouselImageOptimizable('https://picsum.photos/800/600'), true, 'picsum placeholder must optimize');
  assert.equal(isCarouselImageOptimizable('/uploads/local.png'), true, 'same-origin files must optimize');
  assert.equal(isCarouselImageOptimizable('https://example.com/photo.jpg'), false, 'an arbitrary host must stay unoptimized');
  assert.equal(isCarouselImageOptimizable('https://evil-supabase.co/x.png'), false, 'a lookalike host must not match');
  assert.equal(isCarouselImageOptimizable('https://xqgjggvydcheqpjmrmgq.supabase.co.evil.com/x.png'), false, 'a suffix host must not match');
  assert.equal(isCarouselImageOptimizable('data:image/png;base64,AAA'), false, 'data URLs must stay unoptimized');
  assert.equal(isCarouselImageOptimizable(''), false, 'empty src must not optimize');
  assert.equal(isCarouselImageOptimizable(null), false, 'null src must not optimize');
  assert.equal(isCarouselImageOptimizable(undefined), false, 'undefined src must not optimize');
  assert.equal(isCarouselImageOptimizable('not a url'), false, 'garbage must stay unoptimized');
  assert.equal(isCarouselImageOptimizable('ftp://xqgjggvydcheqpjmrmgq.supabase.co/x.png'), false, 'non-http(s) must stay unoptimized');
});

test('PerfTop3 F2-2: helper allowlist matches next.config.ts remotePatterns', () => {
  const config = read('next.config.ts');
  for (const host of CAROUSEL_OPTIMIZABLE_HOSTS) {
    assert.ok(
      config.includes(`hostname: '${host}'`),
      `next.config.ts remotePatterns must allow ${host} or the optimizer will 400`,
    );
  }
  assert.equal(CAROUSEL_OPTIMIZABLE_HOSTS.length, 2, 'allowlist must be exactly the two hosts in remotePatterns');
});

test('PerfTop3 F2-3: carousel Image is optimized conditionally, layout untouched', () => {
  const carousel = read('components/AnnouncementCarousel.tsx');
  assert.ok(
    carousel.includes("unoptimized={!isCarouselImageOptimizable(item.image_url)}"),
    'carousel Image must pass unoptimized=false for optimizable URLs',
  );
  assert.ok(
    !carousel.includes('fill unoptimized onLoadingComplete'),
    'the unconditional `unoptimized` must be gone',
  );
  assert.ok(
    carousel.includes("import { isCarouselImageOptimizable } from '@/lib/carouselImage';"),
    'carousel must import the helper',
  );
  // Nothing else about the slide rendering changed: same sizing, same
  // aspect-ratio measurement, same error fallback, same sizes.
  assert.ok(carousel.includes('object-contain'), 'slide must still use object-contain');
  assert.ok(carousel.includes("sizes={modal ? '(max-width: 640px) 92vw, 620px' : '(max-width: 640px) 78vw, 430px'}"), 'sizes must be unchanged');
  assert.ok(carousel.includes('setRatio(`${img.naturalWidth} / ${img.naturalHeight}`)'), 'ratio measurement must be unchanged');
  assert.ok(carousel.includes('onError={() => { setFailed(true); onMediaReady?.(); }}'), 'error fallback must be unchanged');
});

// ---------------------------------------------------------------------------
// Fix 3 — homepage Supabase queries deduped with React cache() (2026-12-04).
// generateMetadata + the page component each called getPublishedContent(),
// i.e. 8 Supabase round trips per homepage render. React cache() is
// request-scoped, so both calls in one render share one set of 4 queries
// while every new render (ISR revalidation, admin edit) still re-fetches
// fresh data — CMS freshness is unchanged.
//
// NOTE: React's cache() only dedupes inside a React Server Component
// render (the Next.js server runtime provides the cache context). In
// plain node:test there is no such context, so two calls there execute
// twice — that is expected, not a bug. The dedup is pinned here by the
// source contract, and the runtime test below pins that the refactor did
// not change what one call fetches or returns.
// ---------------------------------------------------------------------------

test('PerfTop3 F3-1: getPublishedContent is wrapped in React cache()', () => {
  const service = read('services/cmsService.ts');
  assert.ok(service.includes("import { cache } from 'react';"), 'service must import cache from react');
  assert.ok(
    service.includes('public getPublishedContent = cache(async (): Promise<CmsFullPayload> => {'),
    'getPublishedContent must be defined via cache()',
  );
  // The four parallel queries are still issued in one Promise.all.
  assert.ok(
    service.includes("const [settingsRes, sectionsRes, navRes, clinicsRes] = await Promise.all(["),
    'the four queries must still run in one Promise.all',
  );
});

test('PerfTop3 F3-2: the homepage still calls it from both render sites', () => {
  const page = read('app/page.tsx');
  const metadataBlock = page.slice(page.indexOf('generateMetadata'));
  assert.ok(metadataBlock.includes('cmsService.getPublishedContent()'), 'generateMetadata must still fetch the content');
  const pageBlock = page.slice(page.indexOf('export default async function HomePage'));
  assert.ok(pageBlock.includes('cmsService.getPublishedContent()'), 'HomePage must still fetch the content');
  // Both calls in one render are exactly what cache() dedupes.
  assert.equal(
    page.split('cmsService.getPublishedContent()').length - 1,
    2,
    'the homepage must call getPublishedContent exactly twice per render',
  );
});

test('PerfTop3 F3-3: one call still issues exactly the 4 queries and returns the same payload', async () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = cmsService as unknown as { getSupabaseClient: () => unknown };
  const originalGetClient = service.getSupabaseClient;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key-12345';

    const fromCalls: string[] = [];
    const rows: Record<string, unknown> = {
      website_settings: { ...DEFAULT_WEBSITE_SETTINGS, id: 'default', hospital_website_url: 'https://example.com' },
      homepage_sections: [...DEFAULT_HOMEPAGE_SECTIONS],
      navigation_items: [...DEFAULT_NAV_ITEMS],
      clinics: [
        {
          id: 'audiology',
          name: 'عيادة السمعيات',
          description: 'd',
          location: 'l',
          working_hours: '08:30-14:00',
          days_of_week: [6],
          display_order: 1,
          is_featured_on_homepage: true,
          english_title: 'Audiology',
          accent_color: '#2563EB',
          icon_name: 'Ear',
          is_hospital_confirmed: false,
          is_active: true,
        },
      ],
    };
    const fakeQuery = (data: unknown): unknown => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.order = () => q;
      q.single = () => q;
      q.then = (resolve: (v: unknown) => void) => {
        resolve({ data, error: null });
        return q;
      };
      return q;
    };
    service.getSupabaseClient = () => ({
      from: (table: string) => {
        fromCalls.push(table);
        return fakeQuery(rows[table]);
      },
    });

    const result = await cmsService.getPublishedContent();
    assert.deepEqual(
      fromCalls,
      ['website_settings', 'homepage_sections', 'navigation_items', 'clinics'],
      'one call must issue exactly the four queries, once each',
    );
    assert.equal(result.settings.id, 'default', 'settings must come from the DB row');
    assert.equal(result.settings.hospital_website_url, 'https://example.com', 'settings must keep the DB hospital URL');
    assert.equal(result.sections.length, DEFAULT_HOMEPAGE_SECTIONS.length, 'all visible sections must be returned');
    assert.equal(result.navigation.length, DEFAULT_NAV_ITEMS.length, 'all nav items must be returned');
    assert.equal(result.clinics.length, 1, 'only featured active clinics must be returned');
    assert.deepEqual(result.clinics[0].working_days, ['السبت'], 'clinic working days must map from days_of_week');
  } finally {
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevKey;
    service.getSupabaseClient = originalGetClient;
  }
});
