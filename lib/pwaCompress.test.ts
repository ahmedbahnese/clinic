import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PWA_DIR = join(ROOT, 'public', 'pwa');
const SPLASH_DIR = join(PWA_DIR, 'splash');

// Optimized sizes (2026-12-04, pngquant + Pillow, visually identical to the
// originals — see PWA-COMPRESS-REPORT-2026-12-04.md). The ceiling is the
// optimized size + 5% headroom: if the splash generator
// (scripts/generate_splash_screens.py) is ever re-run without re-compressing,
// these tests fail loudly instead of silently shipping ~6 MB of PNGs again.
const HEADROOM = 1.05;

type PwaImage = { rel: string; width: number; height: number; bytes: number };

const EXPECTED: PwaImage[] = [
  { rel: 'apple-touch-icon.png', width: 512, height: 512, bytes: 127564 },
  { rel: 'splash/splash-1125x2436-dark.png', width: 1125, height: 2436, bytes: 141964 },
  { rel: 'splash/splash-1125x2436-light.png', width: 1125, height: 2436, bytes: 144328 },
  { rel: 'splash/splash-1170x2532-dark.png', width: 1170, height: 2532, bytes: 147832 },
  { rel: 'splash/splash-1170x2532-light.png', width: 1170, height: 2532, bytes: 149835 },
  { rel: 'splash/splash-1179x2556-dark.png', width: 1179, height: 2556, bytes: 150872 },
  { rel: 'splash/splash-1179x2556-light.png', width: 1179, height: 2556, bytes: 151461 },
  { rel: 'splash/splash-1242x2688-dark.png', width: 1242, height: 2688, bytes: 162196 },
  { rel: 'splash/splash-1242x2688-light.png', width: 1242, height: 2688, bytes: 162765 },
  { rel: 'splash/splash-1284x2778-dark.png', width: 1284, height: 2778, bytes: 169726 },
  { rel: 'splash/splash-1284x2778-light.png', width: 1284, height: 2778, bytes: 177785 },
  { rel: 'splash/splash-1290x2796-dark.png', width: 1290, height: 2796, bytes: 168703 },
  { rel: 'splash/splash-1290x2796-light.png', width: 1290, height: 2796, bytes: 175794 },
  { rel: 'splash/splash-640x1136-dark.png', width: 640, height: 1136, bytes: 57314 },
  { rel: 'splash/splash-640x1136-light.png', width: 640, height: 1136, bytes: 58912 },
  { rel: 'splash/splash-750x1334-dark.png', width: 750, height: 1334, bytes: 74919 },
  { rel: 'splash/splash-750x1334-light.png', width: 750, height: 1334, bytes: 75268 },
  { rel: 'splash/splash-828x1792-dark.png', width: 828, height: 1792, bytes: 87949 },
  { rel: 'splash/splash-828x1792-light.png', width: 828, height: 1792, bytes: 87315 },
];

function pngInfo(path: string): { width: number; height: number; bytes: number } {
  const buf = readFileSync(path);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} is not a PNG`);
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR', `${path} has no IHDR chunk`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

test('PWA images are the compressed versions: right size, right dimensions, under ceiling', () => {
  let total = 0;
  for (const expected of EXPECTED) {
    const path = join(PWA_DIR, expected.rel);
    const info = pngInfo(path);
    assert.equal(info.width, expected.width, `${expected.rel} width changed`);
    assert.equal(info.height, expected.height, `${expected.rel} height changed`);
    const ceiling = Math.ceil(expected.bytes * HEADROOM);
    assert.ok(
      info.bytes <= ceiling,
      `${expected.rel} is ${info.bytes} B, over the ${ceiling} B ceiling ` +
        `(compressed size ${expected.bytes} B + 5%) — re-run the compression pipeline`,
    );
    total += info.bytes;
  }
  const totalCeiling = Math.ceil(2472502 * HEADROOM);
  assert.ok(total <= totalCeiling, `PWA images total ${total} B, over the ${totalCeiling} B ceiling`);
});

test('splash directory holds exactly the 18 expected files', () => {
  const actual = readdirSync(SPLASH_DIR).filter((f) => f.endsWith('.png')).sort();
  const expected = EXPECTED.filter((e) => e.rel.startsWith('splash/'))
    .map((e) => e.rel.slice('splash/'.length))
    .sort();
  assert.deepEqual(actual, expected);
});

test('apple-touch-icon is a real file, not a placeholder', () => {
  const path = join(PWA_DIR, 'apple-touch-icon.png');
  assert.ok(statSync(path).size > 100_000, 'apple-touch-icon.png is suspiciously small');
});
