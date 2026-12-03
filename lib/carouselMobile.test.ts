import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const carousel = fs.readFileSync(path.join(root, 'components/AnnouncementCarousel.tsx'), 'utf8');
const globalsCss = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');

// Mobile carousel fix (2026-12-03, revised): side peeks must STAY visible
// (Ahmed: the coverflow peeks are intentional) with a clear ~40-45px portion
// at phone widths, the landscape slide must show fully, and autoplay must
// respect the CMS duration while pausing in the modal / hidden tab.

// Geometry model (matches the live layout): stage = viewport - 24 (px-3
// wrapper); centre card centred in the stage; side card scaled 0.84 about
// its own centre. Visible peek = centre edge - side visual left edge.
function peekPx(viewport: number) {
  const stage = viewport - 24;
  const centre = 0.7 * viewport;
  const centreEdge = (stage - centre) / 2;
  const boxW = 0.52 * viewport;
  const boxLeft = -0.04 * stage;
  const visualLeft = boxLeft + boxW / 2 - (boxW * 0.84) / 2;
  return { peek: centreEdge - visualLeft, viewportLeftEdge: 12 + visualLeft };
}

test('Carousel 1: mobile sizing keeps side peeks visible (~40-51px), desktop unchanged', () => {
  // New mobile base classes (desktop sm: values unchanged).
  assert.ok(carousel.includes('w-[70vw] sm:w-[78vw] max-w-[430px]'), 'centre card must be w-[70vw] sm:w-[78vw]');
  assert.ok(carousel.includes('w-[52vw] sm:w-[58vw] max-w-[340px]'), 'side cards must be w-[52vw] sm:w-[58vw]');
  assert.ok(carousel.includes("left-[-4%] sm:left-[12%]"), 'previous side must sit at left-[-4%] sm:left-[12%]');
  assert.ok(carousel.includes("right-[-4%] sm:right-[12%]"), 'next side must sit at right-[-4%] sm:right-[12%]');
  assert.ok(carousel.includes('scale-[.84]'), 'side cards keep scale-[.84]');
  // Old collapsing geometry must be gone.
  assert.ok(!carousel.includes('left-[2%]'), 'old left-[2%] side offset must be gone');
  assert.ok(!carousel.includes('right-[2%]'), 'old right-[2%] side offset must be gone');
  // Peeks are a clear part of the image at every phone width, and the side
  // card's visible edge stays inside the viewport (no clipping).
  for (const viewport of [360, 390, 428]) {
    const { peek, viewportLeftEdge } = peekPx(viewport);
    assert.ok(peek >= 40 && peek <= 60, `visible peek at ${viewport}px must be 40-60px, got ${peek.toFixed(1)}`);
    assert.ok(viewportLeftEdge >= 12, `side edge at ${viewport}px must stay inside the viewport, got ${viewportLeftEdge.toFixed(1)}`);
  }
});

test('Carousel 2: nav arrows sit on the centre card edge on mobile, desktop unchanged', () => {
  assert.ok(carousel.includes('h-8 w-8 sm:h-10 sm:w-10'), 'arrows must be h-8 w-8 on mobile, h-10 w-10 on desktop');
  assert.ok(carousel.includes('left-[8%]'), 'previous arrow must be at left-[8%] on mobile');
  assert.ok(carousel.includes('right-[8%]'), 'next arrow must be at right-[8%] on mobile');
  assert.ok(carousel.includes('sm:left-[7%]') && carousel.includes('sm:right-[7%]'), 'desktop arrow offsets stay sm:left/right-[7%]');
});

test('Carousel 3: slide image shows fully (object-contain), no side crop', () => {
  assert.ok(carousel.includes('object-contain'), 'MediaPanel must use object-contain');
  assert.ok(!carousel.includes('object-cover'), 'object-cover must not remain in the carousel');
});

test('Carousel 4: modal nav buttons sit inside the dialog edges', () => {
  assert.ok(carousel.includes('absolute left-2 top-1/2 rounded-full'), 'modal previous button must be left-2');
  assert.ok(carousel.includes('absolute right-2 top-1/2 rounded-full'), 'modal next button must be right-2');
  assert.ok(!carousel.includes('left-0 top-1/2 -translate-x-1/2'), 'modal previous button must not stick out with -translate-x-1/2');
  assert.ok(!carousel.includes('right-0 top-1/2 translate-x-1/2'), 'modal next button must not stick out with translate-x-1/2');
});

test('Carousel 5: autoplay resets on manual nav, pauses in modal and hidden tab, duration respected', () => {
  // Timer reset: activeIndex in the interval effect deps.
  assert.ok(carousel.includes('activeIndex, opened, tabVisible]'), 'interval effect deps must include activeIndex, opened, tabVisible');
  // Modal pause.
  assert.ok(carousel.includes('|| opened || !tabVisible'), 'interval must bail while the modal is open or the tab is hidden');
  // Hidden-tab pause.
  assert.ok(carousel.includes("document.addEventListener('visibilitychange'"), 'visibilitychange listener must exist');
  assert.ok(carousel.includes('setTabVisible(!document.hidden)'), 'visibility handler must track document.hidden');
  // CMS duration still drives the interval (default 5s), not a hardcoded value.
  assert.ok(carousel.includes('config?.display?.autoplay_seconds || 5'), 'interval must still come from the CMS duration setting (default 5s)');
  assert.ok(carousel.includes('intervalSeconds * 1000'), 'interval must use the chosen duration in seconds');
});

test('Carousel 6: horizontal-overflow safety net on body (clip, not hidden)', () => {
  // Strip /* */ comments first: the rule's own comment mentions
  // "overflow-x: hidden" as the thing NOT to use.
  const body = (globalsCss.match(/^body\s*\{[^}]*\}/m)?.[0] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(body.includes('overflow-x: clip'), 'body must have overflow-x: clip');
  assert.ok(!body.includes('overflow-x: hidden'), 'body must not use overflow-x: hidden (would break sticky header)');
});
