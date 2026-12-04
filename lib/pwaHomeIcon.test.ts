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

/** Minimal PNG decode (non-interlaced, 8-bit truecolour or palette) to read pixels.
 * The icon was palette-quantized on 2026-12-04 (same picture, visually
 * identical — see PWA-COMPRESS-REPORT-2026-12-04.md), so the decoder must
 * handle colour type 3 (palette) as well as 2 (truecolour). Either way the
 * icon carries no alpha channel. */
function pngPixels(path: string): { width: number; height: number; pixel: (x: number, y: number) => [number, number, number] } {
  const buf = readFileSync(path);
  const chunks = pngChunks(buf);
  const ihdr = chunks.get('IHDR')![0];
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const colorType = ihdr[9];
  assert.equal(ihdr[8], 8, 'expected 8-bit depth');
  assert.ok(colorType === 2 || colorType === 3, `expected truecolour (2) or palette (3), got ${colorType}`);
  assert.equal(ihdr[12], 0, 'expected non-interlaced PNG');
  // No alpha channel: truecolour has none by definition; a palette file
  // must not carry a tRNS chunk with any entry below 255 (fully opaque).
  const trns = chunks.get('tRNS');
  if (trns) {
    for (const entry of trns) {
      for (const alpha of entry) assert.equal(alpha, 255, 'palette icon must not carry transparency');
    }
  }
  const palette = colorType === 3 ? chunks.get('PLTE')![0] : null;
  if (colorType === 3) assert.ok(palette && palette.length % 3 === 0, 'palette PNG needs a PLTE chunk');
  const bpp = colorType === 2 ? 3 : 1;
  const raw = inflateSync(Buffer.concat(chunks.get('IDAT')!));
  const stride = width * bpp;
  const img = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + stride);
    pos += stride;
    const prev = y > 0 ? img.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const out = img.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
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
  // Expand palette indices to RGB24 so pixel() always returns [r, g, b].
  const rgb = colorType === 2 ? img : (() => {
    const out = Buffer.alloc(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const idx = img[i] * 3;
      out[i * 3] = palette![idx];
      out[i * 3 + 1] = palette![idx + 1];
      out[i * 3 + 2] = palette![idx + 2];
    }
    return out;
  })();
  return {
    width,
    height,
    pixel: (x, y) => {
      const o = (y * width + x) * 3;
      return [rgb[o], rgb[o + 1], rgb[o + 2]];
    },
  };
}

const luminance = ([r, g, b]: [number, number, number]) => 0.299 * r + 0.587 * g + 0.114 * b;
/** Dark-blue text pixels of the Arabic/English title + tagline rows. */
const isTextPixel = ([r, _g, b]: [number, number, number]) => b > 120 && b - r > 60 && r < 110;
/** Gold (eagle) or dark pixels of the eagle at the top centre. */
const isEaglePixel = ([r, g, b]: [number, number, number]) =>
  (r > 150 && g > 100 && b < 110) || luminance([r, g, b]) < 110;

test('apple-touch-icon exists at 512x512 with no alpha channel (RGB or palette)', () => {
  assert.ok(existsSync(ICON_PATH), 'missing public/pwa/apple-touch-icon.png');
  const { width, height } = pngPixels(ICON_PATH);
  assert.equal(width, 512, 'icon width must be 512');
  assert.equal(height, 512, 'icon height must be 512');
});

test('icon is the full logo itself — no tile, no added background, full artwork present', () => {
  // Ahmed's instruction (2026-12-03 23:25 EET): «من غير بلاطة خضرا ولا
  // حاجه هي الصورة فقط» — the icon is JUST the image, nothing added.
  // The PR #26 emblem-only crop on a brand-teal tile is rejected, so:
  // there must be no tile colour anywhere in the file.
  const { width, height, pixel } = pngPixels(ICON_PATH);
  let tealPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = pixel(x, y);
      if (p[0] === BRAND_TEAL[0] && p[1] === BRAND_TEAL[1] && p[2] === BRAND_TEAL[2]) tealPixels++;
    }
  }
  assert.equal(tealPixels, 0, 'icon must contain no brand-teal tile pixels at all');

  // The corners are the image's own light sky background, not a tile.
  for (const [x, y] of [[2, 2], [509, 2], [2, 509], [509, 509]] as const) {
    const corner = pixel(x, y);
    assert.notDeepEqual(corner, BRAND_TEAL, `corner (${x},${y}) must not be brand teal`);
    assert.ok(luminance(corner) > 180, `corner (${x},${y}) must be the light sky background, got ${corner}`);
  }

  // The full logo artwork is present, not just the emblem crop: the
  // Arabic/English title + tagline rows carry thousands of dark-blue
  // text pixels (measured 10,962 on the generated icon; the emblem-only
  // crop had none). Threshold is ~10x below the measured value.
  let textPixels = 0;
  for (let y = 320; y < 476; y++) {
    for (let x = 0; x < width; x++) {
      if (isTextPixel(pixel(x, y))) textPixels++;
    }
  }
  assert.ok(textPixels >= 1000, `text band must hold the logo text, found ${textPixels} dark-blue pixels`);

  // The eagle is present at the top centre (measured 4,193 gold/dark
  // pixels in the box; threshold is ~8x below).
  let eaglePixels = 0;
  for (let y = 5; y < 101; y++) {
    for (let x = 220; x < 296; x++) {
      if (isEaglePixel(pixel(x, y))) eaglePixels++;
    }
  }
  assert.ok(eaglePixels >= 500, `eagle must be present at the top centre, found ${eaglePixels} pixels`);

  // The red heart sits at the centre of the full logo — the emblem-only
  // crop had the blue figures / white card there instead.
  const [r, g, b] = pixel(256, 256);
  assert.ok(r > 180 && g < 110 && b < 110, `centre must be the red heart, got (${r},${g},${b})`);
});

test('layout declares the dedicated icon with sizes 512x512, not the full lockup', () => {
  assert.match(
    LAYOUT,
    /apple:\s*\[\s*\{\s*url:\s*'\/pwa\/apple-touch-icon\.png',\s*sizes:\s*'512x512',\s*type:\s*'image\/png'\s*\}\s*\]/,
    'layout must declare apple-touch-icon 512x512',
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
    /apple:\s*\[\s*\{\s*url:\s*'\/pwa\/apple-touch-icon\.png',\s*sizes:\s*'512x512',\s*type:\s*'image\/png'\s*\}\s*\]/,
    'homepage must declare apple-touch-icon 512x512',
  );
  assert.doesNotMatch(meta, /apple:\s*iconUrl/, 'homepage apple icon must not be the CMS favicon');
  // The browser favicon stays CMS-controlled; only the iOS icon is fixed.
  assert.match(meta, /icon:\s*\[\s*\{\s*url:\s*iconUrl,\s*type:\s*'image\/png'\s*\}/);
  assert.match(meta, /shortcut:\s*iconUrl/);
});

test('generator script pins the same icon contract', () => {
  // The source is Ahmed's own 1254x1254 full-logo file, not the 512px lockup.
  assert.match(GENERATOR, /4CCB2E33-D008-4362-8C39-6D366A0D087F\.png/);
  assert.match(GENERATOR, /ICON_SIZE = 512/);
  assert.match(GENERATOR, /convert\('RGB'\)/, 'output must be flattened to RGB (no alpha)');
  // No tile machinery at all: no teal background, no emblem crop, no card.
  assert.doesNotMatch(GENERATOR, /BRAND_BG|EMBLEM_CROP|CARD_SIDE|rounded_rectangle|whiten_background/,
    'generator must not build a tile or crop the emblem');
  assert.doesNotMatch(GENERATOR, /ICON_SIZE = 180/, 'icon must not be 180x180 any more');
});
