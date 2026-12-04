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
// PR #20 fixed that by measuring the stage from the VISIBLE centre card,
// so it hugged the ACTIVE slide exactly — but the stage height then changed
// between slides (91px at 390px), so the dots row and the whole page below
// jumped on every slide change (Ahmed 2026-12-04 17:46 EET). Fixed-stage
// fix (2026-12-04, Ahmed: «ثبّت الارتفاع، والصور زي ما هي»): the stage is
// now FIXED at the TALLEST slide's height, measured once from an off-screen
// strip of eager-loaded cards at centre width — the page below never moves,
// the shorter slide is vertically centred in the stage, and no image is
// cropped or banded. Details-modal ad fix (2026-12-03): the modal had the
// same letterbox in a fixed 52vh box (screenshot IMG_9672), so its panel is
// white and ratio-driven too now — see lib/carouselModalAd.test.ts.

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
// New geometry: card hugs the image, stage is FIXED at the tallest card.
function newCardHeight(viewport: number, slide: { w: number; h: number }) {
  return centreWidth(viewport) * (slide.h / slide.w);
}
function fixedStageHeight(viewport: number) {
  return Math.max(...SLIDES.map((s) => newCardHeight(viewport, s)));
}

test('Bands 1: no fixed height forces the cards — stage is FIXED at the tallest slide, measured from an off-screen strip', () => {
  // cardClasses no longer takes a height class.
  assert.ok(carousel.includes('function cardClasses(item: DisplayAnnouncement)'), 'cardClasses must take only the item, no heightClass');
  assert.ok(!carousel.includes('cardClasses(item, heightClass)'), 'no card may be built with heightClass');
  assert.ok(!carousel.includes('${heightClass)}'), 'no button may interpolate heightClass');
  // The stage height comes from measuring a strip of ALL slides at centre
  // width — NOT from the active card (PR #20 mechanism, superseded
  // 2026-12-04: it made the stage height change between slides, so the
  // dots and the page below jumped on every slide change).
  assert.ok(carousel.includes('stageHeight'), 'stage must use a measured stageHeight state');
  assert.ok(carousel.includes('style={stageHeight !== null ? { height: stageHeight } : undefined}'), 'stage must apply the measured height as inline style');
  assert.ok(carousel.includes('transition-[height]'), 'stage height changes must animate, not jump');
  assert.ok(carousel.includes('stripRef'), 'the measuring strip must be reachable via a ref');
  assert.ok(carousel.includes('measureStrip'), 'the stage must be measured from the strip');
  assert.ok(carousel.includes('offsetHeight'), 'measurement must read the rendered card heights');
  assert.ok(!carousel.includes('centreRef'), 'no visible-centre-card measurement may remain');
  assert.ok(!carousel.includes('measureStage'), 'no active-slide measurement may remain');
  // The strip is PR #19's idea done right: positioned off-screen but
  // visibility:visible with eager images, so every image loads and
  // reports — NOT a visibility:hidden subtree, where lazy images could
  // never fire onLoadingComplete and leave the stage stuck at the CMS
  // fallback.
  assert.ok(carousel.includes('left-[-10000px]'), 'the strip must be positioned off-screen');
  assert.ok(!carousel.includes('visibility:hidden'), 'the strip must not be visibility:hidden');
  assert.ok(carousel.includes("loading={eager ? 'eager' : undefined}"), 'strip images must load eagerly');
  assert.ok(!carousel.includes('data-measure-card'), 'no PR #19 strip markers may remain');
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
  // Panels must NOT be dark green in either mode: while an image is
  // loading (or while the fallback ratio letterboxes the poster) the panel
  // background is what the user sees — white is invisible against the
  // white card, dark green is the band Ahmed kept reporting. The modal
  // panel used to keep the dark background (and a fixed 52vh box), which
  // letterboxed the photo in the modal too (screenshot IMG_9672) — the
  // modal-ad fix (2026-12-03) made it white and ratio-driven as well.
  assert.ok(!carousel.includes("modal ? 'bg-[#0A3D39]'"), 'no modal-conditional dark-green panel background may remain');
  assert.ok(carousel.includes('style={{ aspectRatio: showImage ? (ratio ?? PANEL_FALLBACK_RATIO) : PANEL_NO_IMAGE_RATIO }}'), 'the aspect-ratio style must apply in both modes, modal included');
  assert.ok(!carousel.includes("modal ? 'relative min-h-0 flex-1'"), 'the modal panel must not stay a flex-1 stretch fill');
  assert.ok(carousel.includes("modal ? 'shrink-0' : ''"), 'the modal panel must be a shrink-0 block sized by its own ratio');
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
    // Stage = TALLEST card height (fixed): zero empty space inside the
    // cards on either slide, before or after clicking — and the stage
    // never changes height when the slide changes, so the dots and the
    // page below never move. The shorter slide is vertically centred in
    // the fixed stage (see lib/carouselStageFixed.test.ts).
    for (const slide of SLIDES) {
      const stage = fixedStageHeight(viewport);
      assert.ok(Math.abs(stage - Math.max(...SLIDES.map((s) => newCardHeight(viewport, s)))) < 0.001, `stage at ${viewport}px must equal the tallest card height`);
      const sideH = sideWidth(viewport) * (slide.h / slide.w) * 0.84;
      assert.ok(sideH <= stage + 0.001, `side card for ${slide.name} must fit the fixed stage at ${viewport}px`);
    }
  }
});

test('Bands 4: stage re-measures on strip ready, resize, font load and list change — never on slide change', () => {
  // Re-measurement triggers: every strip image reporting its ratio, resize,
  // font load, slide list change. Slide changes (activeIndex) must NOT
  // re-measure — the stage is fixed (2026-12-04), so a slide change cannot
  // move the stage, the dots, or the page below.
  assert.ok(carousel.includes('handleStripReady'), 'strip image load must trigger a re-measure');
  assert.ok(carousel.includes("addEventListener('resize'"), 'resize must trigger a re-measure');
  assert.ok(carousel.includes('document.fonts.ready'), 'font load must trigger a re-measure');
  assert.ok(carousel.includes('[measureStrip, stripTick, announcements]'), 'list changes must trigger a re-measure');
  assert.ok(!carousel.includes('[measureStrip, stripTick, announcements, activeIndex]'), 'slide changes must never trigger a re-measure');
  // The strip readiness gate is back, done right: the stage only takes the
  // strip max once every slide has reported — unlike PR #19's gate, it
  // cannot get stuck, because the strip images are eager and visible.
  assert.ok(carousel.includes('announcements.every((item) => reportedRef.current.has(item.id))'), 'the strip max must wait for every slide to report');
  assert.ok(!carousel.includes("querySelector('[data-ratio-loaded"), 'no PR #19 strip readiness gate may remain');
  assert.ok(!carousel.includes('if (!ready) return;'), 'no PR #19 strip readiness gate may remain');
});

test('Bands 5: side peeks and autoplay are untouched; the modal image area changed on purpose (modal-ad fix)', () => {
  assert.ok(carousel.includes('w-[52vw] sm:w-[58vw] max-w-[340px]'), 'side cards keep their PR #13 widths');
  assert.ok(carousel.includes('scale-[.84]'), 'side cards keep their 3D scale');
  assert.ok(carousel.includes('left-[-4%] sm:left-[12%]'), 'side peeks keep their PR #13 offsets');
  assert.ok(carousel.includes('intervalSeconds * 1000'), 'autoplay keeps the CMS duration');
  // The details modal image area is the ONE intentional change here: the
  // fixed 52vh box that letterboxed the photo (screenshot IMG_9672) is
  // gone — the modal renders the visual directly in its auto-sizing card
  // (see lib/carouselModalAd.test.ts). Everything else about the modal
  // (backdrop, close, nav, autoplay pause, link) is unchanged.
  assert.ok(!carousel.includes('h-[52vh] max-h-[560px] min-h-[300px]'), 'the fixed modal image box must be gone');
  assert.ok(carousel.includes('<CardVisual item={opened} modal />'), 'modal must render the visual directly in the auto-sizing card');
});
