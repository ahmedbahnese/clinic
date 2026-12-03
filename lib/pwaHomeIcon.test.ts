import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LAYOUT = readFileSync(join(ROOT, 'app', 'layout.tsx'), 'utf8');
const HOMEPAGE = readFileSync(join(ROOT, 'app', 'page.tsx'), 'utf8');
const GENERATOR = readFileSync(join(ROOT, 'scripts', 'generate_apple_touch_icon.py'), 'utf8');
const ICON_PATH = join(ROOT, 'public', 'pwa', 'apple-touch-icon.png');

const BRAND_TEAL: [number, number, number] = [8, 127, 120];

function pngChunks(buf: Buffer): Map<string, Buffer[]> {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'not a PNG');
  const chunks = new Map<string, Buffer[]>();
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (!chunks.has(type)) chunks.set(type, []);
    chunks.get(type)!.push(Buffer.from(data));
    off += 12 + len;
    if (type === 'IEND') break;
  }
  return chunks;
}

/** Minimal PNG decode (non-interlaced, 8-bit truecolour only) to read pixels. */
function pngPixels(path: string): { width: number; height: number; pixel: (x: number, y: number) => [number, number, number] } {
  const buf = readFileSync(path);
  const chunks = pngChunks(buf);
  const ihdr = chunks.get('IHDR')![0];
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  assert.equal(ihdr[8], 8, 'expected 8-bit depth');
  assert.equal(ihdr[9], 2, 'expected truecolour (RGB) — no alpha channel allowed');
  assert.equal(ihdr[12], 0, 'expected non-interlaced PNG');
  const raw = inflateSync(Buffer.concat(chunks.get('IDAT')!));
  const stride = width * 3;
  const img = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + stride);
    pos += stride;
    const prev = y > 0 ? img.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const out = img.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= 3 ? out[i - 3] : 0;
      const b = prev[i];
      const c = i >= 3 ? prev[i - 3] : 0;
      let v: number;
      switch (filter) {
        case 0: v = row[i]; break;
        case 1: v = row[i] + a; break;
        case 2: v = row[i] + b; break;
        case 3: v = row[i] + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = row[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`unsupported PNG filter ${filter}`);
      }
      out[i] = v & 0xff;
    }
  }
  return {
    width,
    height,
    pixel: (x, y) => {
      const o = (y * width + x) * 3;
      return [img[o], img[o + 1], img[o + 2]];
    },
  };
}

test('apple-touch-icon exists at 180x180, RGB with no alpha channel', () => {
  assert.ok(existsSync(ICON_PATH), 'missing public/pwa/apple-touch-icon.png');
  const { width, height } = pngPixels(ICON_PATH);
  assert.equal(width, 180, 'icon width must be 180');
  assert.equal(height, 180, 'icon height must be 180');
});

test('icon corners are the solid brand teal, never transparent or black', () => {
  const { pixel } = pngPixels(ICON_PATH);
  for (const [x, y] of [[2, 2], [177, 2], [2, 177], [177, 177]] as const) {
    assert.deepEqual(pixel(x, y), BRAND_TEAL, `corner (${x},${y}) must be brand teal`);
  }
  // The emblem is present in the middle: not teal, not blank white.
  const centre = pixel(90, 90);
  assert.notDeepEqual(centre, BRAND_TEAL, 'centre must show the emblem, not the background');
  assert.notDeepEqual(centre, [255, 255, 255], 'centre must show the emblem, not blank card');
});

test('layout declares the dedicated icon with sizes 180x180, not the full lockup', () => {
  assert.match(
    LAYOUT,
    /apple:\s*\[\s*\{\s*url:\s*'\/pwa\/apple-touch-icon\.png',\s*sizes:\s*'180x180',\s*type:\s*'image\/png'\s*\}\s*\]/,
    'layout must declare apple-touch-icon 180x180',
  );
  assert.doesNotMatch(LAYOUT, /apple:\s*'\/logo-main\.png'/, 'apple icon must not be the full lockup');
  // The other icon entries are untouched: favicon + logo-main stay as-is.
  assert.match(LAYOUT, /url:\s*'\/logo-main\.png',\s*type:\s*'image\/png'/);
  assert.match(LAYOUT, /url:\s*'\/icon\.png',\s*type:\s*'image\/png'/);
  assert.match(LAYOUT, /url:\s*'\/favicon\.ico'/);
});

test('homepage generateMetadata does not override the apple icon with the CMS favicon', () => {
  // The homepage is the page users Share -> Add to Home Screen from, and
  // its generateMetadata overrides the root layout's icons. It used to set
  // `apple: iconUrl` (the CMS favicon / full lockup), which silently
  // undid the layout fix on exactly that page.
  const meta = HOMEPAGE.slice(HOMEPAGE.indexOf('generateMetadata'));
  assert.match(
    meta,
    /apple:\s*\[\s*\{\s*url:\s*'\/pwa\/apple-touch-icon\.png',\s*sizes:\s*'180x180',\s*type:\s*'image\/png'\s*\}\s*\]/,
    'homepage must declare apple-touch-icon 180x180',
  );
  assert.doesNotMatch(meta, /apple:\s*iconUrl/, 'homepage apple icon must not be the CMS favicon');
  // The browser favicon stays CMS-controlled; only the iOS icon is fixed.
  assert.match(meta, /icon:\s*\[\s*\{\s*url:\s*iconUrl,\s*type:\s*'image\/png'\s*\}/);
  assert.match(meta, /shortcut:\s*iconUrl/);
});

test('generator script pins the same icon contract', () => {
  assert.match(GENERATOR, /BRAND_BG = \(8, 127, 120\)/);
  assert.match(GENERATOR, /ICON_SIZE = 180/);
  assert.match(GENERATOR, /EMBLEM_CROP = \(0, 0, 512, 308\)/);
  assert.match(GENERATOR, /convert\('RGB'\)/, 'output must be flattened to RGB (no alpha)');
});
