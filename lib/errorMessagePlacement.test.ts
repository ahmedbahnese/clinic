import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Regression tests for the 2026-12-09 report: on the booking page the
// server-error banner renders at the TOP of the form (above all fields)
// while the submit button is at the BOTTOM. On a failed submit NO branch
// scrolled anywhere (only SUCCESS scrolled to top), so the user stayed at
// the bottom, saw nothing, and could keep pressing the re-enabled button
// without ever seeing why the booking failed.
//
// The owner's design (2026-12-09 06:03 EET): «خلي رسالة الخطا ف مكانها
// فوق والصفحة بتطلع ليها تلقائي» — the error stays ONLY at the top, in
// its place, and the page scrolls up to it automatically on ANY failure.
// No second copy near the submit button.
//
// The fix: a ref on the top banner + a useEffect on [serverError] that
// scrolls the banner into view — covering all four failure branches in
// one place, after React has committed the banner.
//
// What must NOT change: the banner's place and styling, the four Arabic
// error messages, the success scroll-to-top, and the Turnstile submit
// guard.

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const page = read('app/appointments/new/page.tsx');

const WALK_IN_MSG =
  'هذه الخدمة بالحضور المباشر فقط ولا يتم الحجز الإلكتروني بها. يرجى التوجه للاستقبال في نفس اليوم.';
const TURNSTILE_WAIT_MSG =
  'جارٍ التحقق من أنك لست روبوتًا، يرجى الانتظار لحظة ثم إعادة المحاولة.';
const SERVER_REJECT_MSG = 'تعذر تسجيل طلب الحجز، يرجى المحاولة لاحقاً';
const CONNECTION_MSG = 'حدث خطأ في الاتصال بالخادم، يرجى إعادة المحاولة بعد قليل.';
const RED_CLASSES = 'bg-red-50 border border-red-200 text-red-700';

test('Error placement 1: a serverErrorRef exists on the top banner', () => {
  assert.ok(
    page.includes('const serverErrorRef = useRef<HTMLDivElement | null>(null);'),
    'serverErrorRef ref declaration is missing',
  );
  const bannerIdx = page.indexOf('{/* Server Error Alert Banner */}');
  assert.ok(bannerIdx !== -1, 'top banner comment is missing');
  const bannerSnippet = page.slice(bannerIdx, bannerIdx + 600);
  assert.ok(
    bannerSnippet.includes('ref={serverErrorRef}'),
    'top banner must carry ref={serverErrorRef}',
  );
  assert.ok(bannerSnippet.includes(RED_CLASSES), 'top banner must keep the red styling');
  assert.ok(bannerSnippet.includes('{serverError}'), 'top banner must render {serverError}');
});

test('Error placement 2: the top banner is the ONLY error copy — no bottom copy', () => {
  // Exactly one place renders {serverError}: the top banner.
  const copies = page.split('{serverError}').length - 1;
  assert.equal(copies, 1, `expected exactly 1 {serverError} render site, found ${copies}`);
  assert.ok(!page.includes('submitErrorRef'), 'no bottom-copy ref (submitErrorRef) may remain');
  // Nothing between the awaiting-Turnstile waiting message and the
  // submit button may render the error.
  const waitingIdx = page.indexOf('جارٍ التحقق من أنك لست روبوتًا، انتظر لحظة…');
  const buttonIdx = page.indexOf('type="submit"');
  assert.ok(waitingIdx !== -1 && buttonIdx !== -1, 'waiting message / submit button not found');
  const between = page.slice(waitingIdx, buttonIdx);
  assert.ok(!between.includes('serverError'), 'no error copy may sit above the submit button');
  // The banner still sits above the <form>, in its place.
  const bannerIdx = page.indexOf('{/* Server Error Alert Banner */}');
  const formIdx = page.indexOf('<form onSubmit');
  assert.ok(bannerIdx < formIdx, 'top banner must still render above the <form>');
});

test('Error placement 3: a useEffect on [serverError] scrolls the banner into view', () => {
  const scrollCall =
    "serverErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })";
  const scrollIdx = page.indexOf(scrollCall);
  assert.ok(scrollIdx !== -1, 'scrollIntoView call on serverErrorRef is missing');
  // The effect body must guard on serverError and depend on [serverError].
  const effectRegion = page.slice(Math.max(0, scrollIdx - 400), scrollIdx + 200);
  assert.ok(effectRegion.includes('if (serverError)'), 'scroll effect must guard on serverError');
  assert.ok(effectRegion.includes('}, [serverError]);'), 'scroll effect must depend on [serverError]');
  // The scroll is wired once, in the effect — no failure branch scrolls
  // on its own (the four branches only set the error).
  const scrolls = page.split('scrollIntoView').length - 1;
  assert.equal(scrolls, 1, `expected exactly 1 scrollIntoView call, found ${scrolls}`);
});

test('Error placement 4: all four failure branches still set the error (and only the error)', () => {
  for (const msg of [WALK_IN_MSG, TURNSTILE_WAIT_MSG, SERVER_REJECT_MSG, CONNECTION_MSG]) {
    assert.ok(page.includes(msg), `failure message changed or missing: ${msg}`);
  }
  assert.ok(
    page.includes("if (activeService?.isWalkInOnly) {"),
    'walk-in-only failure branch is missing',
  );
  assert.ok(
    page.includes('if (isTurnstileConfigured() && !turnstileToken) {'),
    'Turnstile-waiting failure branch is missing',
  );
  assert.ok(
    page.includes("setServerError(result.error || 'تعذر تسجيل طلب الحجز، يرجى المحاولة لاحقاً');"),
    'server-rejection failure branch is missing',
  );
  assert.ok(
    page.includes("setServerError('حدث خطأ في الاتصال بالخادم، يرجى إعادة المحاولة بعد قليل.');"),
    'connection-error failure branch is missing',
  );
});

test('Error placement 5: success scroll-to-top and Turnstile guard are unchanged', () => {
  assert.ok(
    page.includes("window.scrollTo({ top: 0, behavior: 'smooth' })"),
    'success scroll-to-top is missing or changed',
  );
  assert.ok(
    page.includes('disabled={submitting || isOffline || Boolean(activeService?.isWalkInOnly) || awaitingTurnstile}'),
    'submit button disabled condition changed',
  );
  assert.ok(
    page.includes('جارٍ التحقق من أنك لست روبوتًا، انتظر لحظة…'),
    'awaiting-Turnstile waiting message is missing',
  );
});
