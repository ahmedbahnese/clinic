import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  IOS_SPLASH_SCREENS,
  PWA_DARK_BG,
  PWA_EARLY_BACKGROUND_CSS,
  PWA_LIGHT_BG,
  iosStartupImages,
  splashMediaQuery,
  splashUrl,
} from './pwaLaunch.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LAYOUT = readFileSync(join(ROOT, 'app', 'layout.tsx'), 'utf8');
const MANIFEST_SRC = readFileSync(join(ROOT, 'app', 'manifest.ts'), 'utf8');
const SPLASH_DIR = join(ROOT, 'public', 'pwa', 'splash');

function pngDimensions(path: string): { width: number; height: number } {
  const buf = readFileSync(path);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} is not a PNG`);
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR', `${path} has no IHDR chunk`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('manifest launch colours are branded, never black', () => {
  assert.match(MANIFEST_SRC, /background_color:\s*'#F6F9FB'/);
  assert.match(MANIFEST_SRC, /theme_color:\s*'#087F78'/);
  assert.match(MANIFEST_SRC, /display:\s*'standalone'/);
  assert.doesNotMatch(MANIFEST_SRC, /background_color:\s*'#000000'/);
  assert.doesNotMatch(MANIFEST_SRC, /background_color:\s*'#000'/);
});

test('layout declares iOS startup images via appleWebApp.startupImage', () => {
  assert.match(LAYOUT, /startupImage:\s*iosStartupImages\(\)/);
  assert.match(LAYOUT, /import \{\s*iosStartupImages/);
});

test('every declared startup image exists on disk with the exact PNG size', () => {
  const declared = iosStartupImages();
  assert.equal(declared.length, IOS_SPLASH_SCREENS.length * 2, 'one light + one dark image per screen');
  for (const { url } of declared) {
    const path = join(ROOT, 'public', url);
    assert.ok(existsSync(path), `missing splash file: ${url}`);
    const { width, height } = pngDimensions(path);
    const screen = IOS_SPLASH_SCREENS.find((s) => splashUrl(s, 'light') === url || splashUrl(s, 'dark') === url);
    assert.ok(screen, `no screen table entry for ${url}`);
    assert.equal(width, screen.width, `${url} width`);
    assert.equal(height, screen.height, `${url} height`);
  }
});

test('no orphan splash files: every file on disk is declared', () => {
  const onDisk = readdirSync(SPLASH_DIR).filter((f) => f.endsWith('.png')).sort();
  const declared = iosStartupImages().map(({ url }) => url.split('/').pop()).sort();
  assert.deepEqual(onDisk, declared);
});

test('splash media queries match one iPhone size each, dark variants gated on dark mode', () => {
  const seen = new Set<string>();
  for (const screen of IOS_SPLASH_SCREENS) {
    for (const theme of ['light', 'dark'] as const) {
      const query = splashMediaQuery(screen, theme);
      assert.ok(!seen.has(query), `duplicate media query: ${query}`);
      seen.add(query);
      assert.match(query, new RegExp(`device-width: ${screen.deviceWidth}px`));
      assert.match(query, new RegExp(`device-height: ${screen.deviceHeight}px`));
      assert.match(query, new RegExp(`-webkit-device-pixel-ratio: ${screen.pixelRatio}`));
      assert.match(query, /orientation: portrait/);
      if (theme === 'dark') {
        assert.match(query, /prefers-color-scheme: dark/);
      } else {
        assert.doesNotMatch(query, /prefers-color-scheme: dark/);
      }
    }
  }
});

test('early paint background is branded per theme, never black', () => {
  assert.ok(PWA_EARLY_BACKGROUND_CSS.includes(PWA_LIGHT_BG), 'light background present');
  assert.ok(PWA_EARLY_BACKGROUND_CSS.includes(PWA_DARK_BG), 'dark background present');
  assert.doesNotMatch(PWA_EARLY_BACKGROUND_CSS, /#000000/);
  assert.match(PWA_EARLY_BACKGROUND_CSS, /html\[data-theme="dark"\]/);
  assert.match(PWA_EARLY_BACKGROUND_CSS, /prefers-color-scheme:dark/);
  // The inline style is in the head, right after the theme init script
  // (which sets data-theme first), so the first paint already matches.
  assert.match(LAYOUT, /PWA_EARLY_BACKGROUND_CSS/);
  const head = LAYOUT.slice(LAYOUT.indexOf('<head>'), LAYOUT.indexOf('</head>'));
  assert.ok(
    head.indexOf('bsch-theme-init') < head.indexOf('PWA_EARLY_BACKGROUND_CSS'),
    'theme script runs before the early-background style',
  );
  assert.doesNotMatch(head, /src=/, 'no external script in <head> to block first paint');
});

test('viewport declares both colour schemes so WebKit never paints its own dark canvas', () => {
  assert.match(LAYOUT, /colorScheme:\s*'light dark'/);
});

test('homepage preconnects to the Supabase storage host for announcement images', () => {
  assert.match(LAYOUT, /<link rel="preconnect" href="https:\/\/xqgjggvydcheqpjmrmgq\.supabase\.co" \/>/);
});
