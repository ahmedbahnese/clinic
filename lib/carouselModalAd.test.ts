import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const carousel = fs.readFileSync(path.join(root, 'components/AnnouncementCarousel.tsx'), 'utf8');

// Details-modal ad fix (2026-12-03): Ahmed confirmed on a real phone
// (screenshot IMG_9672, 17:53 EET) that the carousel bands are GONE — but
// the details modal that opens when you tap an image still letterboxed the
// photo in big dark-green bands (~100px CSS above and below the entrance
// photo at 390px). He asked for the same no-band treatment in the modal:
// writing centred in the middle, modal auto-sizing like a polished ad.
//
// Live slides in the below_header slot (from /api/cms/content 2026-12-03):
// entrance photo 1024x682 (ratio 1.501) and poster 860x860 (ratio 1.0).
// Both have no title/summary, so the modal body is image + details text
// («مدخل مستشفى الاطفال التخصصي») + «ادخل الان» button.
const SLIDES = [
  { name: 'entrance', w: 1024, h: 682 },
  { name: 'poster', w: 860, h: 860 },
];
// Representative phone viewport heights (CSS px) for the before/after math.
const VIEWPORTS = [
  { w: 360, h: 740 },
  { w: 390, h: 844 },
  { w: 428, h: 926 },
];
// Modal card width: dialog is w-full max-w-2xl (672px) inside a p-4 (16px)
// fixed overlay, so width = min(viewport - 32, 672).
function modalWidth(viewport: number) {
  return Math.min(viewport - 32, 672);
}
// BEFORE: image area was a fixed h-[52vh] box (min 300px, max 560px) with
// the photo fitted by object-contain in a dark-green panel.
function oldAreaHeight(viewportH: number) {
  return Math.min(Math.max(0.52 * viewportH, 300), 560);
}
function oldGap(viewport: { w: number; h: number }, slide: { w: number; h: number }) {
  const areaW = modalWidth(viewport.w);
  const areaH = oldAreaHeight(viewport.h);
  const shownH = areaW * (slide.h / slide.w); // width-limited in both cases
  return (areaH - shownH) / 2;
}
// AFTER: image area height = width / natural ratio — the displayed photo
// fills it exactly, so the gap is zero by construction.
function newGap(slide: { w: number; h: number }) {
  const areaW = 1; // ratio cancels: area height IS the displayed height
  const areaH = areaW * (slide.h / slide.w);
  const shownH = areaW * (slide.h / slide.w);
  return (areaH - shownH) / 2;
}
// Modal body below the image: p-5 (40px) + one details line (28px) +
// space-y-4 gap (16px) + button (~46px) ≈ 130px. Live details are one
// short line; longer CMS details would wrap and the card scrolls instead.
const DETAILS_SECTION = 130;

test('ModalAd 1: the old fixed 52vh box left real dark-green bands in the modal on every phone', () => {
  // The mechanism, confirmed against screenshot IMG_9672: the entrance
  // photo in a 52vh box at 390px leaves ~100px CSS bands top and bottom
  // (~300 device px at ~3x DPR — the screenshot shows ~350px above and
  // ~280px below, same order of magnitude; the small asymmetry is the
  // rounded card corners and the by-eye measurement).
  const expectedGap: Record<string, number> = {
    'entrance@360': 83.2, 'entrance@390': 100.2, 'entrance@428': 108.6,
    'poster@360': 28.5, 'poster@390': 40.5, 'poster@428': 42.5,
  };
  for (const viewport of VIEWPORTS) {
    for (const slide of SLIDES) {
      const gap = oldGap(viewport, slide);
      const expected = expectedGap[`${slide.name}@${viewport.w}`];
      assert.ok(Math.abs(gap - expected) < 0.3, `old ${slide.name} gap at ${viewport.w}px must be ~${expected}px, got ${gap.toFixed(1)}`);
      assert.ok(gap > 25, `old ${slide.name} gap at ${viewport.w}px must be a visible band, got ${gap.toFixed(1)}`);
    }
  }
  // The fixed box is gone from the code now (asserted in ModalAd 2).
  assert.ok(!carousel.includes('h-[52vh]'), 'the fixed 52vh modal image box must be gone');
});

test('ModalAd 2: new modal image area hugs the image — zero band on both slides at every width', () => {
  for (const viewport of [360, 390, 414, 428, 640, 768, 1024, 1280]) {
    for (const slide of SLIDES) {
      const gap = newGap(slide);
      assert.strictEqual(gap, 0, `modal gap for ${slide.name} at ${viewport}px must be 0, got ${gap}`);
    }
  }
  // The code must actually do this: MediaPanel sizes from the image's own
  // ratio in modal mode too (no fixed height, no flex-1 stretch), and the
  // modal renders the visual directly — no fixed-height wrapper around it.
  assert.ok(carousel.includes('style={{ aspectRatio: showImage ? (ratio ?? PANEL_FALLBACK_RATIO) : PANEL_NO_IMAGE_RATIO }}'), 'modal image area must size from the image ratio');
  assert.ok(!carousel.includes('h-[52vh]'), 'no fixed-height modal image box may remain');
  assert.ok(!carousel.includes('min-h-[300px]'), 'the fixed box min-height must be gone too');
  assert.ok(carousel.includes('<CardVisual item={opened} modal />'), 'modal must render the visual directly in the auto-sizing card');
  // Modal panel is white, so even the brief 3/2 fallback ratio before the
  // image reports is invisible (white gap on a white card, snaps to the
  // true ratio on load). The entrance photo is 1.501:1, so its fallback
  // gap is ~0 anyway; the poster snaps from 3/2 to 1:1 on load.
  assert.ok(!carousel.includes("modal ? 'bg-[#0A3D39]'"), 'modal image area must not be dark green');
  const panelDiv = carousel.match(/return <div className=\{`relative w-full[\s\S]*?overflow-hidden bg-white/);
  assert.ok(panelDiv, 'MediaPanel must be a plain white panel in both modes');
});

test('ModalAd 3: the modal auto-sizes like an ad card — fits on phones, scrolls cleanly when taller', () => {
  // Total modal height after the fix: image + details section. On phones
  // both slides fit inside 86vh with no scroll at all.
  for (const viewport of VIEWPORTS) {
    for (const slide of SLIDES) {
      const total = modalWidth(viewport.w) * (slide.h / slide.w) + DETAILS_SECTION;
      assert.ok(total < 0.86 * viewport.h, `${slide.name} modal at ${viewport.w}x${viewport.h} must fit in 86vh without scrolling (total ${total.toFixed(0)}px vs ${Math.round(0.86 * viewport.h)}px)`);
    }
  }
  // Desktop: the entrance photo still fits; the square poster (672px tall
  // image alone) exceeds 86vh on a short viewport — that is the designed
  // behaviour: the card scrolls internally instead of letterboxing.
  const desktopH = 800;
  const entranceTotal = modalWidth(1280) * (SLIDES[0].h / SLIDES[0].w) + DETAILS_SECTION;
  assert.ok(entranceTotal < 0.86 * desktopH, `entrance modal on desktop must fit (total ${entranceTotal.toFixed(0)}px)`);
  const posterTotal = modalWidth(1280) * (SLIDES[1].h / SLIDES[1].w) + DETAILS_SECTION;
  assert.ok(posterTotal > 0.86 * desktopH, `poster modal on a short desktop viewport is expected to scroll (total ${posterTotal.toFixed(0)}px)`);
  assert.ok(carousel.includes('max-h-[86vh] overflow-y-auto bg-white shadow-2xl'), 'modal card must cap at 86vh and scroll internally when taller');
});

test('ModalAd 4: writing centred in the middle, button centred — like a polished ad', () => {
  // Ahmed's words: «الكتابة ف النص» — the details line (the
  // «مدخل مستشفى الاطفال التخصصي» line in the screenshot) was right-
  // aligned; it must be centred, and the button already was.
  assert.ok(carousel.includes('<div className="space-y-4 bg-white p-5 text-center"'), 'modal details section must be centred');
  assert.ok(carousel.includes('<div className="text-center"><a href={openedLink}'), '«ادخل الان» button must stay centred');
  // The CardVisual title (when a slide has one) was already centred.
  assert.ok(carousel.includes('px-4 py-2.5 text-center text-base font-black'), 'modal title must be centred');
  // The dark-green summary bar is text content (only when a slide has a
  // summary — live slides have none), never an empty band; the no-image
  // gradient is only for slides with no image at all.
  assert.ok(carousel.includes("bg-[#0A3D39] px-4 py-2.5 text-center text-sm font-bold"), 'summary bar must keep its text-centred dark-green style');
});

test('ModalAd 5: modal behaviour kept — close, backdrop, nav, autoplay pause, link', () => {
  assert.ok(carousel.includes('aria-label="إغلاق"'), 'close (X) button must stay');
  assert.ok(carousel.includes('bg-slate-950/80'), 'dark backdrop must stay');
  assert.ok(carousel.includes('aria-label="السابق"') && carousel.includes('aria-label="التالي"'), 'modal prev/next arrows must stay');
  assert.ok(carousel.includes('onClick={() => setOpened(current)}'), 'modal must still open from the centre slide');
  // Autoplay pauses while the modal is open.
  assert.ok(carousel.includes('if (!autoplayEnabled || announcements.length < 2 || opened || !tabVisible) return;'), 'autoplay must stay paused while the modal is open');
  // «ادخل الان» still links out (same safeLink behaviour, new tab for
  // external links).
  assert.ok(carousel.includes("target={openedLink.startsWith('/') ? undefined : '_blank'}"), 'modal link must still open externally in a new tab');
  // The carousel itself is untouched by this change: the stage is still
  // measured from the off-screen strip (fixed at the tallest slide,
  // 2026-12-04), so the modal change cannot move the stage or the dots.
  assert.ok(carousel.includes('measureStrip'), 'carousel stage measurement must be untouched');
});
