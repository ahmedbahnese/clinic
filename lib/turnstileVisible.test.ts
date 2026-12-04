import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleTurnstileExpired } from './turnstileWidget.ts';

// Regression tests for the 2026-12-04 18:03 EET outage: with
// `appearance: 'interaction-only'` (PR #35) the verification never appeared
// on Ahmed's Android Chrome and booking did not work. Reproduced live: the
// widget renders, the challenge iframe loads, background checks run ~2-5 s,
// then silence — no token, no checkbox, no error — and the submit (not
// disabled on an empty token) fails with a server 403 telling the user to
// complete a verification they cannot see. The fix restores the ALWAYS
// visible checkbox (the state that worked 2026-12-04 10:14/10:48 EET).
// These tests pin the visible presentation + the fail-visibly submit path
// so no future change can silently hide the widget again. (Test 3 was
// superseded 2026-12-04 19:13 EET by the submit guard — see
// lib/turnstileSubmitGuard.test.ts: the button is now disabled while the
// token is missing, instead of letting the submit fail with the 403.)

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Turnstile visible 1: render options use appearance always — the checkbox is always shown', () => {
  const widget = read('components/TurnstileWidget.tsx');
  // Scope to the render() call: the string 'interaction-only' still appears
  // in comments explaining why it must not be used — the ban is on the
  // render option, not the word.
  const renderBlock = widget.match(/window\.turnstile\.render\(containerRef\.current, \{[\s\S]*?\}\);/);
  assert.ok(renderBlock, 'render call found');
  assert.match(renderBlock[0], /appearance: 'always'/);
  assert.doesNotMatch(renderBlock[0], /appearance: 'interaction-only'/);
  // The widget container is rendered plain — never display:none / hidden.
  assert.match(widget, /<div ref=\{containerRef\} \/>/);
  assert.doesNotMatch(widget, /display:\s*'none'/);
  assert.doesNotMatch(widget, /className="[^"]*\bhidden\b/);
});

test('Turnstile visible 2: expiry auto-reset (PR #35 improvement) is still in place', () => {
  const widget = read('components/TurnstileWidget.tsx');
  assert.match(widget, /'expired-callback': handleTurnstileExpired\(resetWidget/);
  assert.match(widget, /import \{ handleTurnstileExpired \} from '@\/lib\/turnstileWidget'/);
  // The helper still resets BEFORE notifying (runtime check, mocked).
  const order: string[] = [];
  handleTurnstileExpired(
    () => order.push('reset'),
    () => order.push('onExpire')
  )();
  assert.deepEqual(order, ['reset', 'onExpire']);
});

test('Turnstile visible 3: booking submit is GUARDED while the token is missing (not silently submittable)', () => {
  const bookingPage = read('app/appointments/new/page.tsx');
  // SUPERSEDED 2026-12-04 19:13 EET: Ahmed submitted before the slow
  // (non-interactive, background-only) verification finished and got the
  // 403 "complete the robot check" error. The old contract ("button never
  // disabled on an empty token, server error shown") is replaced by the
  // submit guard — see lib/turnstileSubmitGuard.test.ts for the full pin.
  // The token is still passed through (undefined when empty) and the
  // server error is still shown for real failures.
  assert.match(bookingPage, /turnstileToken: turnstileToken \|\| undefined/);
  assert.match(bookingPage, /setServerError\(result\.error \|\| /);
  // The submit button IS disabled while awaiting the token.
  assert.match(bookingPage, /disabled=\{submitting \|\| Boolean\(activeService\?\.isWalkInOnly\) \|\| awaitingTurnstile\}/);
  // A waiting message is shown while awaiting (and hidden once the token
  // arrives or when Turnstile is not configured).
  assert.match(bookingPage, /جارٍ التحقق من أنك لست روبوتًا، انتظر لحظة…/);
  // The handler also refuses without a token (Enter-key submissions
  // bypass a disabled button).
  assert.match(bookingPage, /if \(isTurnstileConfigured\(\) && !turnstileToken\)/);
});

test('Turnstile visible 4: preconnect to challenges.cloudflare.com is still in place', () => {
  const layout = read('app/layout.tsx');
  assert.match(layout, /<link rel="preconnect" href="https:\/\/challenges\.cloudflare\.com" \/>/);
});
