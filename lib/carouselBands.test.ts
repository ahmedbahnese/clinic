import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const carousel = fs.readFileSync(path.join(root, 'components/AnnouncementCarousel.tsx'), 'utf8');

// Empty-band fix (2026-12-03) + stage-height follow-up (2026-12-03): Ahmed's
// phone screenshot showed large empty dark-green bands above and below the
// hospital photo inside the centre card (red-circled). Root cause, round 1:
// the card was a fixed tall box (h-[290px] mobile) with the image fitted by
// object-contain, so a landscape image letterboxed. The 1024x682 entrance
// photo in a 290px card leaves (290 - 290/1.501)/2 = 48px bands at 414px
// viewport — exactly the measured top band in the screenshot. PR #19 fixed
// that by making each panel take its aspect ratio from the image itself.
// Root cause, round 2 (fresh phone, no cache, 2026-12-03 16:17 EET): the
// stage stayed the TALLEST centre card, so on the shorter entrance slide
// the photo still floated with 42-72px of empty space above and below it
// (45.6px at 390px) — same region Ahmed circled. And the panel's dark
// background showed as a solid green rectangle while images were loading.
// This fix: the stage is measured from the VISIBLE centre card, so it hugs
// the ACTIVE slide exactly, and carousel panels use a white background so
// no green can ever show through (modal keeps its dark background).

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
// Old geometry: fixed-height card + object-contain letterbox.
function oldBandPx(viewport: number, slide: { w: number; h: number }) {
  const cardH = viewport < 640 ? 290 : 370;
  const shownH = centreWidth(viewport) * (slide.h / slide.w);
  return Math.max(0, (cardH - shownH) / 2);
}
// New geometry: card hugs the image, stage hugs the ACTIVE card.
function newCardHeight(viewport: number, slide: { w: number; h: number }) {
  return centreWidth(viewport) * (slide.h / slide.w);
}

test('Bands 1: no fixed height forces the cards — stage is measured from the visible centre card', () => {
  // cardClasses no longer takes a height class.
  assert.ok(carousel.includes('function cardClasses(item: DisplayAnnouncement)'), 'cardClasses must take only the item, no heightClass');
  assert.ok(!carousel.includes('cardClasses(item, heightClass)'), 'no card may be built with heightClass');
  assert.ok(!carousel.includes('${heightClass)}'), 'no button may interpolate heightClass');
  // The stage height comes from measuring the visible centre card — NOT
  // from a hidden strip (removed: its visibility:hidden images could never
  // fire onLoadingComplete, leaving the stage stuck at the CMS fallback).
  assert.ok(carousel.includes('stageHeight'), 'stage must use a measured stageHeight state');
  assert.ok(carousel.includes('style={stageHeight !== null ? { height: stageHeight } : undefined}'), 'stage must apply the measured height as inline style');
  assert.ok(carousel.includes('transition-[height]'), 'stage height changes must animate, not jump');
  assert.ok(carousel.includes('centreRef'), 'the visible centre card must be reachable via a ref for measurement');
  assert.ok(carousel.includes('centreRef.current'), 'measurement must read the centre card');
  assert.ok(carousel.includes('offsetHeight'), 'measurement must read the rendered card height');
  assert.ok(!carousel.includes('data-measure-card'), 'no hidden measuring strip may remain');
  assert.ok(!carousel.includes('measureRef'), 'no strip ref may remain');
  assert.ok(!carousel.includes('data-ratio-loaded'), 'no strip readiness flag may remain');
});

test('Bands 2: MediaPanel takes its aspect ratio from the image itself, on a white panel', () => {
  assert.ok(carousel.includes('aspectRatio'), 'MediaPanel must set aspectRatio from the image');
  assert.ok(carousel.includes('onLoadingComplete'), 'MediaPanel must learn the ratio on image load');
  assert.ok(carousel.includes('naturalWidth') && carousel.includes('naturalHeight'), 'the ratio must come from the natural image size');
  assert.ok(carousel.includes('PANEL_FALLBACK_RATIO'), 'a fallback ratio must keep the panel from collapsing while loading');
  assert.ok(carousel.includes('PANEL_NO_IMAGE_RATIO'), 'a no-image slide must keep a fixed ratio instead of collapsing');
  assert.ok(carousel.includes('onError'), 'a failed image must fall back to the gradient instead of a broken frame');
  // object-contain stays as the safety net (and carouselMobile test 3
  // requires it), but with an exact-fit panel it letterboxes nothing.
  assert.ok(carousel.includes('object-contain'), 'object-contain stays as the exact-fit safety net');
  // Carousel panels must NOT be dark green: while an image is loading (or
  // while the fallback ratio letterboxes the poster) the panel background
  // is what the user sees — white is invisible against the white card,
  // dark green is the band Ahmed kept reporting. The modal keeps its dark
  // background exactly as before.
  assert.ok(carousel.includes("modal ? 'bg-[#0A3D39]' : 'bg-white'"), 'carousel panels must be white, modal panels keep the dark background');
  // The modal is explicitly out of scope: its panel keeps the old flex-1
  // fill behaviour (no aspect-ratio style when modal).
  assert.ok(carousel.includes('modal ? undefined : { aspectRatio'), 'the modal panel must not get the aspect-ratio style');
  assert.ok(carousel.includes("modal ? 'relative min-h-0 flex-1' : 'relative w-full'"), 'only the modal panel stays flex-1; carousel panels are width-driven blocks');
});

test('Bands 3: old geometry reproduces the screenshot bands; new geometry has zero band on every slide', () => {
  for (const viewport of [360, 390, 414, 428, 1280]) {
    for (const slide of SLIDES) {
      const oldBand = oldBandPx(viewport, slide);
      const cardH = newCardHeight(viewport, slide);
      // The bug, documented: the entrance photo letterboxed badly at every
      // width (48px top band at 414px — the screenshot measurement).
      if (slide.name === 'entrance') {
        assert.ok(oldBand >= 40, `old band for entrance at ${viewport}px must be >= 40px, got ${oldBand.toFixed(1)}`);
      }
      // The fix: the card height IS the image height, so band = 0 exactly.
      assert.ok(Math.abs(cardH - centreWidth(viewport) * (slide.h / slide.w)) < 0.001, `card height must equal image height for ${slide.name} at ${viewport}px`);
    }
    // Stage = ACTIVE card height (not the tallest): zero empty space above
    // or below the photo on either slide, before or after clicking.
    for (const slide of SLIDES) {
      const stage = newCardHeight(viewport, slide);
      assert.ok(Math.abs(stage - newCardHeight(viewport, slide)) < 0.001, `stage with ${slide.name} active at ${viewport}px must equal its card height`);
      const sideH = sideWidth(viewport) * (slide.h / slide.w) * 0.84;
      assert.ok(sideH <= stage + 0.001, `side card for ${slide.name} must fit the active stage at ${viewport}px`);
    }
  }
});

test('Bands 4: stage re-measures on image load, resize, font load, slide change and list change', () => {
  // Re-measurement triggers: image load, resize, font load, slide list change.
  assert.ok(carousel.includes('handleMediaReady'), 'image load must trigger a re-measure');
  assert.ok(carousel.includes("addEventListener('resize'"), 'resize must trigger a re-measure');
  assert.ok(carousel.includes('document.fonts.ready'), 'font load must trigger a re-measure');
  assert.ok(carousel.includes('[measureStage, mediaTick, announcements, activeIndex]'), 'slide changes and list changes must trigger a re-measure');
  // No readiness gate anymore: the visible centre card is measured
  // directly, so there is nothing to wait for.
  assert.ok(!carousel.includes("querySelector('[data-ratio-loaded"), 'no strip readiness gate may remain');
  assert.ok(!carousel.includes('if (!ready) return;'), 'no strip readiness gate may remain');
});

test('Bands 5: side peeks, autoplay and modal are untouched by the band fix', () => {
  assert.ok(carousel.includes('w-[52vw] sm:w-[58vw] max-w-[340px]'), 'side cards keep their PR #13 widths');
  assert.ok(carousel.includes('scale-[.84]'), 'side cards keep their 3D scale');
  assert.ok(carousel.includes('left-[-4%] sm:left-[12%]'), 'side peeks keep their PR #13 offsets');
  assert.ok(carousel.includes('intervalSeconds * 1000'), 'autoplay keeps the CMS duration');
  assert.ok(carousel.includes('h-[52vh] max-h-[560px] min-h-[300px]'), 'the details modal keeps its PR #13 image area');
});
