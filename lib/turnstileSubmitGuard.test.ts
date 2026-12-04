import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isTurnstileConfigured } from './turnstileWidget.ts';

// Regression tests for the 2026-12-04 19:13 EET report: the verification
// works again (visible checkbox restored by PR #37) BUT it is slow, and
// Ahmed got the error telling him to complete the robot check when he
// booked or requested a track lookup — because the submit button was NOT
// disabled while the token was empty, so he submitted before the token
// was issued and the server gate 403'd him.
//
// The fix is the submit guard, on ALL THREE widget instances (booking
// form, track lookup, cancel-request modal): the submit stays disabled
// until the token arrives, with a clear Arabic waiting message. The token
// arrives via the background check — the widget is NON-INTERACTIVE since
// 2026-12-04 19:17 EET (no checkbox), so the waiting message is the only
// signal. On expiry the auto-reset clears the token and the guard
// re-engages until the fresh token arrives. When Turnstile is NOT
// configured the guard is off entirely (the forms submit as before).
//
// The guard must never trap the user: if the widget script fails to load,
// TurnstileWidget shows its own Arabic load-failure error and the waiting
// message is hidden (the button stays disabled, but with an explanation
// and a "refresh the page" instruction — never silently dead).

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const WAITING = 'جارٍ التحقق من أنك لست روبوتًا، انتظر لحظة…';
const HANDLER_GUARD = "if (isTurnstileConfigured() && !turnstileToken)";

test('Submit guard 1: isTurnstileConfigured() follows the public site key', () => {
  const saved = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  try {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    assert.equal(isTurnstileConfigured(), false);
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '0x4AAAAAAGfXLCS8b-3Ubb_-';
    assert.equal(isTurnstileConfigured(), true);
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '';
    assert.equal(isTurnstileConfigured(), false);
  } finally {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = saved;
  }
});

test('Submit guard 2: booking submit is disabled while awaiting the token, with a waiting message', () => {
  const page = read('app/appointments/new/page.tsx');
  // Guard derivation: configured AND no token yet.
  assert.match(page, /const awaitingTurnstile = isTurnstileConfigured\(\) && !turnstileToken;/);
  // Button disabled while awaiting (in addition to submitting / walk-in-only).
  assert.match(page, /disabled=\{submitting \|\| Boolean\(activeService\?\.isWalkInOnly\) \|\| awaitingTurnstile\}/);
  // Waiting message shown while awaiting (hidden once the token arrives).
  assert.match(page, new RegExp(WAITING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(page, /\{awaitingTurnstile && !turnstileLoadFailed && \(/);
  // The waiting message is NOT shown when the widget script failed to
  // load — TurnstileWidget's own error is the explanation instead.
  assert.match(page, /onLoadError=\{\(\) => setTurnstileLoadFailed\(true\)\}/);
  // Handler guard: Enter-key submission bypasses a disabled button, so
  // the handler refuses without a token (when configured).
  assert.match(page, new RegExp(HANDLER_GUARD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  // The guard is imported, and the expiry path still clears the token
  // (so the guard re-engages after the 300 s auto-reset).
  assert.match(page, /import \{ isTurnstileConfigured \} from '@\/lib\/turnstileWidget'/);
  assert.match(page, /onExpire=\{\(\) => setTurnstileToken\(''\)\}/);
});

test('Submit guard 3: track lookup submit is disabled while awaiting the token, with a waiting message', () => {
  const page = read('app/appointments/track/page.tsx');
  assert.match(page, /const awaitingTurnstile = isTurnstileConfigured\(\) && !turnstileToken;/);
  assert.match(page, /disabled=\{loading \|\| awaitingTurnstile\}/);
  assert.match(page, new RegExp(WAITING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(page, /\{awaitingTurnstile && !turnstileLoadFailed && \(/);
  assert.match(page, /onLoadError=\{\(\) => setTurnstileLoadFailed\(true\)\}/);
  // Handler guard for the Enter-key path (form onSubmit).
  assert.match(page, new RegExp(HANDLER_GUARD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(page, /import \{ isTurnstileConfigured \} from '@\/lib\/turnstileWidget'/);
  assert.match(page, /onExpire=\{\(\) => setTurnstileToken\(''\)\}/);
});

test('Submit guard 4: cancel-request submit is disabled while awaiting its own token', () => {
  const page = read('app/appointments/track/page.tsx');
  // The cancel surface has its OWN token (a 'track' token cannot verify
  // a cancel), so it has its own guard state.
  assert.match(page, /const awaitingCancelTurnstile = isTurnstileConfigured\(\) && !cancelTurnstileToken;/);
  assert.match(page, /disabled=\{isCancelling \|\| awaitingCancelTurnstile\}/);
  assert.match(page, /\{awaitingCancelTurnstile && !cancelTurnstileLoadFailed && \(/);
  assert.match(page, /onLoadError=\{\(\) => setCancelTurnstileLoadFailed\(true\)\}/);
  // Handler guard: refuse without the cancel token when configured.
  assert.match(page, /if \(isTurnstileConfigured\(\) && !cancelTurnstileToken\)/);
  assert.match(page, /onExpire=\{\(\) => setCancelTurnstileToken\(''\)\}/);
});

test('Submit guard 5: widget reports script load failure to the caller', () => {
  const widget = read('components/TurnstileWidget.tsx');
  // The onLoadError prop exists and is called in both failure branches:
  // the script-load catch AND the script-loaded-but-no-API-object branch.
  assert.match(widget, /onLoadError\?: \(\) => void;/);
  assert.match(widget, /callbacksRef\.current\.onLoadError\?\.\(\)/);
  // The widget still shows its own Arabic load-failure error.
  assert.match(widget, /تعذّر تحميل التحقق الأمني — يرجى تحديث الصفحة وإعادة المحاولة/);
  // The guard-relevant presentation is untouched: appearance 'always'
  // stays in the render options (ignored in non-interactive mode, kept
  // as the documented fallback if the mode is ever switched back to
  // Managed — do NOT remove it).
  const renderBlock = widget.match(/window\.turnstile\.render\(containerRef\.current, \{[\s\S]*?\}\);/);
  assert.ok(renderBlock, 'render call found');
  assert.match(renderBlock[0], /appearance: 'always'/);
  // Expiry auto-reset (PR #35) is still wired.
  assert.match(widget, /'expired-callback': handleTurnstileExpired\(resetWidget/);
});

test('Submit guard 6: guard is OFF when Turnstile is not configured', () => {
  // Every guard expression is `isTurnstileConfigured() && !<token>` —
  // when the site key is absent the expression is false, the button is
  // enabled, and no waiting message shows. No form gates on the token
  // unconditionally.
  for (const rel of ['app/appointments/new/page.tsx', 'app/appointments/track/page.tsx']) {
    const page = read(rel);
    assert.doesNotMatch(page, /disabled=\{[^}]*!turnstileToken[^}]*\}/);
    assert.doesNotMatch(page, /disabled=\{[^}]*!cancelTurnstileToken[^}]*\}/);
  }
});
