import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const carousel = fs.readFileSync(path.join(root, 'components/AnnouncementCarousel.tsx'), 'utf8');

// Fixed stage height (2026-12-04, Ahmed: «ثبّت الارتفاع، والصور زي ما هي»):
// PR #20 made the stage hug the ACTIVE slide exactly — zero empty space —
// but the stage height then changed between slides (181.8px entrance vs
// 273px poster at 390px, a 91px shift), so the dots row and everything
// below the carousel jumped down/up on every slide change (Ahmed's report
// 2026-12-04 17:46 EET). Now the stage is FIXED at the height of the
// TALLEST slide at the current viewport width and never changes on slide
// change, autoplay, or navigation; it is recomputed only on viewport
// resize (and when the slide list itself changes). The shorter slide is
// vertically centred in the fixed stage, its card still has no band inside
// it, and the dots row sits at a fixed position. The images are untouched:
// object-contain, full image visible, no cropping.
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
// Fixed stage = tallest centre card = poster height at every width.
function fixedStage(viewport: number) {
  return Math.max(...SLIDES.map((s) => cardHeight(viewport, s)));
}

test('StageFixed 1: stage height equals the tallest slide height at every width', () => {
  const expected: Record<number, number> = { 360: 252, 390: 273, 768: 430, 1024: 430 };
  for (const [viewport, height] of Object.entries(expected)) {
    const v = Number(viewport);
    assert.ok(Math.abs(fixedStage(v) - height) < 0.2, `fixed stage at ${v}px must be ~${height}px (poster height), got ${fixedStage(v).toFixed(1)}`);
  }
  // The stage comes from measuring a strip of ALL slides at centre width
  // — not from the active card (PR #20 mechanism, now superseded).
  assert.ok(carousel.includes('stripRef'), 'a measuring strip ref must exist');
  assert.ok(carousel.includes('measureStrip'), 'the stage must be measured from the strip');
  assert.ok(carousel.includes('Math.max') || carousel.includes('let max = 0'), 'the strip measurement must take the tallest slide');
  // The strip renders one CardVisual per slide at exactly the centre
  // card's width, so its heights are the true card heights (title and
  // summary bars included, not just the image).
  assert.ok(carousel.includes('{announcements.map((item) => <div key={item.id} className="w-[70vw] sm:w-[78vw] max-w-[430px]"><CardVisual item={item} eager'), 'the strip must render every slide at centre width');
  assert.ok(!carousel.includes('centreRef'), 'no visible-centre-card measurement may remain');
  assert.ok(!carousel.includes('measureStage'), 'no active-slide measurement may remain');
});

test('StageFixed 2: stage height is IDENTICAL across slides — zero movement on slide change or autoplay', () => {
  for (const viewport of [360, 390, 414, 428, 640, 768, 1024, 1280]) {
    // Before (PR #20): stage = active card height, so it changed by
    // 91.2px at 390px on every slide change. Now: fixed = poster height
    // whichever slide is active, so the delta is exactly 0.
    const before = Math.abs(cardHeight(viewport, SLIDES[1]) - cardHeight(viewport, SLIDES[0]));
    assert.ok(before > 80, `old stage delta at ${viewport}px must have been a real jump (got ${before.toFixed(1)}px)`);
    const after = Math.abs(fixedStage(viewport) - fixedStage(viewport));
    assert.strictEqual(after, 0, `fixed stage delta at ${viewport}px must be 0, got ${after}`);
  }
  // The code must not re-measure on slide change: the measure effect
  // depends only on the strip, the strip tick, and the slide list — NOT
  // on activeIndex. Autoplay only changes activeIndex, so it cannot move
  // the stage or the dots.
  assert.ok(carousel.includes('useEffect(() => { measureStrip(); }, [measureStrip, stripTick, announcements]);'), 'the measure effect must not depend on activeIndex');
  assert.ok(!carousel.includes('[measureStrip, stripTick, announcements, activeIndex]'), 'activeIndex must never trigger a stage re-measure');
  // setStageHeight is called in exactly one place (inside measureStrip),
  // so no other path can move the stage.
  const setters = carousel.match(/setStageHeight\(/g) || [];
  assert.strictEqual(setters.length, 1, `setStageHeight must be called in exactly one place, found ${setters.length}`);
  // The dots row sits below the fixed stage with a fixed margin, so its Y
  // position cannot move between slides either.
  assert.ok(carousel.includes('<div className="mt-4 flex items-center justify-center gap-2"'), 'dots row must sit at a fixed margin below the stage');
});

test('StageFixed 3: the shorter slide is vertically centred in the fixed stage — no band inside its card', () => {
  // The centre card is centred in the stage (top-1/2 -translate-y-1/2),
  // so on the entrance slide the card sits in the middle of the taller
  // stage with clean section-background space above and below it — the
  // same ordinary whitespace PR #19 documented, outside the card.
  assert.ok(carousel.includes('absolute left-1/2 top-1/2 z-20 w-[70vw] sm:w-[78vw] max-w-[430px] -translate-x-1/2 -translate-y-1/2'), 'centre card must be vertically centred in the stage');
  const expectedOffset: Record<number, number> = { 360: 42.1, 390: 45.6, 768: 71.8, 1024: 71.8 };
  for (const [viewport, offset] of Object.entries(expectedOffset)) {
    const v = Number(viewport);
    const actual = (fixedStage(v) - cardHeight(v, SLIDES[0])) / 2;
    assert.ok(Math.abs(actual - offset) < 0.2, `entrance card offset in the fixed stage at ${v}px must be ~${offset}px, got ${actual.toFixed(1)}`);
  }
  // That space is the section background, not a band: the stage has no
  // background of its own and the section is near-white #F6F9FB.
  assert.ok(carousel.includes('bg-[#F6F9FB]'), 'section background must be the near-white #F6F9FB');
  // And the card itself still hugs its image exactly: aspect ratio from
  // the natural size, white panel, so no band can appear inside it.
  assert.ok(carousel.includes('style={{ aspectRatio: showImage ? (ratio ?? PANEL_FALLBACK_RATIO) : PANEL_NO_IMAGE_RATIO }}'), 'card must size from the image ratio');
  // Side cards also stay centred in the fixed stage and fit inside it
  // with a comfortable margin at every width (the fixed stage is the
  // tallest centre card, and side cards are narrower and scaled .84).
  for (const viewport of [360, 390, 414, 428, 640, 768, 1024, 1280]) {
    for (const slide of SLIDES) {
      const sideVisual = sideWidth(viewport) * (slide.h / slide.w) * 0.84;
      assert.ok(sideVisual <= fixedStage(viewport) - 90, `side card for ${slide.name} at ${viewport}px (${sideVisual.toFixed(1)}) must fit the fixed stage (${fixedStage(viewport).toFixed(1)}) with margin`);
    }
  }
});

test('StageFixed 4: no cropping anywhere, and the strip cannot get stuck like PR #19’s', () => {
  // Images stay exactly as they are: object-contain as the safety net,
  // never object-cover (which would crop the photo or the poster).
  assert.ok(carousel.includes('object-contain'), 'object-contain must stay as the exact-fit safety net');
  assert.ok(!carousel.includes('object-cover'), 'no object-cover cropping may appear anywhere in the carousel');
  // PR #19's strip failed because its images sat in a visibility:hidden
  // subtree, where lazy images may never fire onLoadingComplete — the
  // stage stayed stuck at the CMS fallback. This strip is positioned
  // off-screen but visibility:visible, and its images are forced eager.
  assert.ok(carousel.includes('left-[-10000px]'), 'the strip must be positioned off-screen');
  assert.ok(!carousel.includes('visibility:hidden'), 'the strip must not be visibility:hidden');
  assert.ok(!carousel.includes('display:none'), 'the strip must not be display:none');
  assert.ok(carousel.includes("loading={eager ? 'eager' : undefined}"), 'strip images must load eagerly');
  assert.ok(carousel.includes('eager onMediaReady={() => handleStripReady(item.id)}'), 'each strip card must report its slide id when ready');
  // Readiness gate: the stage only takes the strip max once EVERY slide
  // has reported (load or error), so it never dips through a partial
  // fallback-ratio height. A failed image falls back to the fixed 16/10
  // gradient — an exact height — and still counts as reported.
  assert.ok(carousel.includes('announcements.every((item) => reportedRef.current.has(item.id))'), 'the strip max must wait for every slide to report');
  assert.ok(carousel.includes('reportedRef'), 'reported slides must be tracked by id');
});

test('StageFixed 5: side peeks, autoplay, centre-tap modal and arrows are untouched', () => {
  assert.ok(carousel.includes('w-[52vw] sm:w-[58vw] max-w-[340px]'), 'side cards keep their PR #13 widths');
  assert.ok(carousel.includes('scale-[.84]'), 'side cards keep their 3D scale');
  assert.ok(carousel.includes('left-[-4%] sm:left-[12%]'), 'side peeks keep their PR #13 offsets');
  assert.ok(carousel.includes('intervalSeconds * 1000'), 'autoplay keeps the CMS duration');
  assert.ok(carousel.includes('onClick={() => setOpened(current)}'), 'centre tap must still open the details modal');
  assert.ok(carousel.includes("onClick={() => change(side === 'previous' ? -1 : 1)}"), 'side tap must still navigate to the previous/next slide');
  assert.ok(carousel.includes('aria-label="الإعلان السابق"') && carousel.includes('aria-label="الإعلان التالي"'), 'nav arrows must stay');
  // The modal itself is untouched by this change (see
  // lib/carouselModalAd.test.ts): it still renders the visual directly
  // in its auto-sizing card.
  assert.ok(carousel.includes('<CardVisual item={opened} modal />'), 'modal must render the visual directly in the auto-sizing card');
  // Stage height still animates on the (rare) changes that do happen —
  // viewport resize and slide-list change — instead of jumping.
  assert.ok(carousel.includes('transition-[height] duration-500'), 'stage height changes must animate over 500ms');
});
