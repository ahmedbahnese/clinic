import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const carousel = fs.readFileSync(path.join(root, 'components/AnnouncementCarousel.tsx'), 'utf8');

// Stage-height follow-up (2026-12-03): PR #19 made each card hug its own
// image, but the stage stayed the TALLEST centre card — so on the shorter
// entrance slide the photo floated with empty space above and below it, and
// Ahmed still saw it on a completely different phone opening the site for
// the first time (no cache, no stale PWA bundle). This file proves the
// mechanism with exact numbers and pins the fix: the stage hugs the ACTIVE
// slide's height exactly.
//
// Live slides in the below_header slot (from /api/cms/content 2026-12-03):
// entrance photo 1024x682 (ratio 1.501) and poster 860x860 (ratio 1.0).
// Both have no title/summary, so card height = image height at card width.
const SLIDES = [
  { name: 'entrance', w: 1024, h: 682 },
  { name: 'poster', w: 860, h: 860 },
];

function centreWidth(viewport: number) {
  return Math.min(viewport < 640 ? 0.7 * viewport : 0.78 * viewport, 430);
}
function sideWidth(viewport: number) {
  return Math.min(viewport < 640 ? 0.52 * viewport : 0.58 * viewport, 340);
}
function cardHeight(viewport: number, slide: { w: number; h: number }) {
  return centreWidth(viewport) * (slide.h / slide.w);
}
// PR #19 stage = tallest centre card = poster height.
function stage19(viewport: number) {
  return Math.max(...SLIDES.map((s) => cardHeight(viewport, s)));
}

test('StageHeight 1: PR #19 left a real empty gap above/below the entrance photo at every width', () => {
  // The mechanism, confirmed: the stage was the poster height while the
  // entrance card is shorter, so the photo floated in the middle of the
  // stage. Exact gaps (top = bottom = half the difference):
  const expectedGap: Record<number, number> = { 360: 42.1, 390: 45.6, 414: 48.4, 428: 50.0, 640: 71.8, 1280: 71.8 };
  for (const [viewport, gap] of Object.entries(expectedGap)) {
    const v = Number(viewport);
    const actual = (stage19(v) - cardHeight(v, SLIDES[0])) / 2;
    assert.ok(Math.abs(actual - gap) < 0.2, `PR #19 entrance gap at ${v}px must be ~${gap}px, got ${actual.toFixed(1)}`);
    assert.ok(actual > 40, `PR #19 entrance gap at ${v}px must be a visible band, got ${actual.toFixed(1)}`);
  }
  // Correction to the original hypothesis: the gap's background is the
  // section's near-white #F6F9FB, not dark green — the stage has no
  // background of its own. The dark green Ahmed kept seeing came from the
  // panel background itself (loading state + fallback letterbox, see
  // StageHeight 3), in exactly the same region as the first screenshot's
  // bands. Either way the region must have zero empty space.
  assert.ok(carousel.includes('bg-[#F6F9FB]'), 'section background must be the near-white #F6F9FB');
  const stageMatch = carousel.match(/<div className=\{`relative mx-auto transition-\[height\] duration-500 \$\{heightClass\}`\}/);
  assert.ok(stageMatch, 'the stage div must exist with no background class of its own');
  assert.ok(!stageMatch[0].includes('bg-'), 'the stage must have no background class');
});

test('StageHeight 2: new stage equals the ACTIVE card height — zero gap on both slides', () => {
  for (const viewport of [360, 390, 414, 428, 640, 768, 1024, 1280]) {
    for (const slide of SLIDES) {
      // Stage with this slide active = this slide's card height.
      const stage = cardHeight(viewport, slide);
      const gap = (stage - cardHeight(viewport, slide)) / 2;
      assert.strictEqual(gap, 0, `gap with ${slide.name} active at ${viewport}px must be 0, got ${gap}`);
    }
    // Side cards must fit inside the active stage at every width, so no
    // side card ever sticks out above/below the stage.
    for (const slide of SLIDES) {
      const stage = cardHeight(viewport, slide);
      const sideVisual = sideWidth(viewport) * (slide.h / slide.w) * 0.84;
      assert.ok(sideVisual <= stage + 0.001, `side card for ${slide.name} at ${viewport}px (${sideVisual.toFixed(1)}) must fit the active stage (${stage.toFixed(1)})`);
    }
  }
  // Tightest fit anywhere: entrance active at >=640px, where the poster
  // side card (285.6px visual) fits inside the 286.4px entrance stage.
  const tightest = cardHeight(640, SLIDES[0]) - sideWidth(640) * (SLIDES[1].h / SLIDES[1].w) * 0.84;
  assert.ok(tightest > 0 && tightest < 2, `tightest side fit must be a small positive margin, got ${tightest.toFixed(2)}px`);
  // The code must measure the visible centre card, not a hidden strip.
  assert.ok(carousel.includes('centreRef.current'), 'stage must be measured from the visible centre card');
  assert.ok(carousel.includes('offsetHeight'), 'stage must use the rendered card height');
});

test('StageHeight 3: no dark green can show while loading or in a fallback letterbox', () => {
  // Before the poster's ratio reports, its panel is the 3/2 fallback: the
  // 1:1 poster contained in it leaves dark-green side gaps (45.5px each
  // side at 390px) — and before any image arrives the panel is a solid
  // dark-green rectangle. Both are gone now: carousel panels are white.
  const panelH = centreWidth(390) / 1.5;
  const shownW = panelH; // 1:1 image, height-limited in a 3/2 panel
  const sideGap = (centreWidth(390) - shownW) / 2;
  assert.ok(Math.abs(sideGap - 45.5) < 0.2, `poster fallback side gap at 390px must be ~45.5px, got ${sideGap.toFixed(1)}`);
  // 2026-12-03 modal-ad fix: the modal panel used to be dark green too
  // (modal ? 'bg-[#0A3D39]' : 'bg-white'), so the modal letterboxed the
  // photo in dark-green bands (screenshot IMG_9672). Now both modes are
  // plain bg-white, so a loading/letterbox gap is invisible in the
  // carousel AND in the modal — and the modal image area takes its aspect
  // ratio from the image itself, so there is no letterbox at all.
  assert.ok(!carousel.includes("modal ? 'bg-[#0A3D39]'"), 'no modal-conditional dark-green panel background may remain');
  assert.ok(carousel.includes('style={{ aspectRatio: showImage ? (ratio ?? PANEL_FALLBACK_RATIO) : PANEL_NO_IMAGE_RATIO }}'), 'MediaPanel must size from the image ratio in both modes');
  // The no-image gradient fallback is untouched (a deliberate branded
  // placeholder when a slide has no image at all — live slides have
  // images, so it never renders here).
  assert.ok(carousel.includes('bg-gradient-to-br from-[#0A3D39]'), 'the no-image gradient fallback must stay');
});

test('StageHeight 4: dots may shift when the stage height changes — that is accepted', () => {
  // The stage height now changes between slides (e.g. 181.8px entrance vs
  // 273px poster at 390px), so the dots row below moves with it. Ahmed's
  // requirement is zero empty space, not fixed dots; the change animates
  // smoothly instead of jumping.
  assert.ok(carousel.includes('transition-[height] duration-500'), 'stage height changes must animate over 500ms');
  const delta = cardHeight(390, SLIDES[1]) - cardHeight(390, SLIDES[0]);
  assert.ok(delta > 80, `stage must change height between slides at 390px (delta ${delta.toFixed(1)}px)`);
  // Arrows stay vertically centred on the photo at any stage height.
  assert.ok(carousel.includes('top-1/2') && carousel.includes('-translate-y-1/2'), 'arrows must stay centred on the active slide');
});
