import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Ahmed 2026-12-03 14:37 EET: fix the 8 approved "looks-broken" items from
// FULL-SITE-REVIEW-2026-12-03.md §4 (H1, H2, B3, B4, S3, S4, S5, S6).
// Explicitly NOT in this batch (Ahmed's decisions, do not add tests for
// them here): B1 track-page unlock form stays as-is, B2 no reference
// number on the printed ticket, G1 text-2xs/3xs theme block, S2 staff
// header collapse. These are source assertions in the same style as the
// Security tests: they pin the classes/structure each fix must keep.

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('Broken-look 1 (H1): public header keeps the hamburger until lg', () => {
  const src = read('components/SiteHeader.tsx');
  assert.ok(src.includes('hidden lg:flex items-center gap-1.5'), 'desktop nav shows at lg');
  assert.ok(src.includes('hidden lg:flex items-center gap-2'), 'left cluster shows at lg');
  assert.ok(src.includes('flex lg:hidden items-center gap-2'), 'mobile controls show below lg');
  assert.ok(src.includes('lg:hidden border-t border-[#E2E8EE]'), 'drawer hides at lg');
  assert.ok(!src.includes('hidden md:flex'), 'no md: nav breakpoint left');
  assert.ok(!src.includes('md:hidden'), 'no md: drawer breakpoint left');
});

test('Broken-look 2 (H2): dark mode remaps the via-white gradient stop', () => {
  const css = read('app/globals.css');
  assert.ok(css.includes('html[data-theme="dark"] [class~="via-white"]'));
  assert.ok(css.includes('--tw-gradient-via: #142624 !important;'));
  // The from-white override this sits next to must stay intact.
  assert.ok(css.includes('html[data-theme="dark"] [class~="from-white"]'));
});

test('Broken-look 3 (B3): cancel modal scrolls and has 44px targets', () => {
  const src = read('app/appointments/track/page.tsx');
  assert.ok(src.includes('flex items-start sm:items-center justify-center p-4 overflow-y-auto'));
  assert.ok(src.includes('max-w-md w-full max-h-[90dvh] overflow-y-auto'));
  assert.ok(src.includes('min-h-11 min-w-11 flex items-center justify-center'));
  // Both footer buttons reach the 44px minimum.
  const footerStart = src.indexOf('إرسال طلب الإلغاء للمراجعة');
  assert.ok(footerStart > 0);
  const footer = src.slice(Math.max(0, footerStart - 1200), footerStart);
  assert.equal((footer.match(/min-h-11/g) || []).length, 2);
});

test('Broken-look 4 (B4): booking date select has no decorative icon over the chevron', () => {
  const src = read('app/appointments/new/page.tsx');
  const selectAt = src.indexOf('id="appointmentDate"');
  assert.ok(selectAt > 0);
  const selectBlock = src.slice(selectAt, src.indexOf('</select>', selectAt) + 20);
  assert.ok(!selectBlock.includes('Calendar'), 'no Calendar icon inside the date select');
  // The DOB date input keeps its own icon (out of scope, untouched).
  assert.equal((src.match(/<Calendar className="absolute left-3\.5/g) || []).length, 1);
});

test('Broken-look 5 (S3): mobile queue card shows date and time on separate lines', () => {
  const src = read('app/staff/(protected)/dashboard/page.tsx');
  assert.ok(
    !src.includes('{formatArabicDate(apt.appointmentDate)} (الساعة {apt.appointmentTime})'),
    'date + time are no longer one truncated span',
  );
  assert.ok(src.includes('{formatArabicDate(apt.appointmentDate)}'));
  assert.ok(src.includes('الساعة {apt.appointmentTime}'));
});

test('Broken-look 6 (S4): clinics admin tab fits 360px', () => {
  const src = read('app/staff/(protected)/dashboard/page.tsx');
  assert.ok(src.includes("p-4 sm:p-6 shadow-2xs space-y-6"), 'clinics container pads down on phones');
  assert.ok(src.includes('flex flex-wrap items-center justify-between gap-2'));
  assert.ok(src.includes('min-w-0 truncate">{clinic.name}'));
  assert.ok(src.includes('flex items-center gap-1.5 shrink-0'));
});

test('Broken-look 7 (S5): login top bar and footer fit 360px', () => {
  const src = read('app/staff/login/page.tsx');
  assert.ok(src.includes('flex flex-wrap items-center justify-between gap-2'));
  assert.ok(src.includes('hidden sm:inline">بوابة الدخول الموحدة لموظفي المستشفى'));
  // Footer uses a real 10px size (G1 theme block is out of scope, so the
  // dead text-2xs class is replaced here, not defined globally).
  assert.ok(src.includes('text-[10px] leading-relaxed'));
  assert.ok(!src.includes('text-2xs text-[#8493A6] py-3 flex items-center'));
});

test('Broken-look 8 (S6): dashboard toast cannot stick out past the viewport', () => {
  const src = read('app/staff/(protected)/dashboard/page.tsx');
  assert.ok(src.includes('w-full max-w-[calc(100vw-2.5rem)] sm:max-w-sm no-print'));
  assert.ok(!src.includes('z-[60] max-w-sm no-print'), 'uncapped max-w-sm toast is gone');
});
