import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleTurnstileExpired } from './turnstileWidget.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// --- Runtime tests: the expiry callback wiring (mocked, no 300 s wait) ---

test('Turnstile UX 1: on expiry the widget resets BEFORE the caller is notified', () => {
  const order: string[] = [];
  const handler = handleTurnstileExpired(
    () => order.push('reset'),
    () => order.push('onExpire')
  );
  handler();
  assert.deepEqual(order, ['reset', 'onExpire']);
});

test('Turnstile UX 2: expiry without an onExpire listener still resets', () => {
  let resets = 0;
  const handler = handleTurnstileExpired(() => resets++);
  handler();
  assert.equal(resets, 1);
});

test('Turnstile UX 3: a failing reset still notifies the caller (no stale token left)', () => {
  let notified = false;
  const handler = handleTurnstileExpired(
    () => {
      throw new Error('widget already removed');
    },
    () => {
      notified = true;
    }
  );
  handler();
  assert.equal(notified, true);
});

// --- Source-contract tests: the widget render options + preconnect ---

test('Turnstile UX 4: widget renders with appearance always (VISIBLE checkbox — regression: interaction-only dead-ended booking 2026-12-04)', () => {
  const widget = read('components/TurnstileWidget.tsx');
  // Scoped to the render() call: 'interaction-only' still appears in
  // comments explaining why it must not be used.
  const renderBlock = widget.match(/window\.turnstile\.render\(containerRef\.current, \{[\s\S]*?\}\);/);
  assert.ok(renderBlock, 'render call found');
  assert.match(renderBlock[0], /appearance: 'always'/);
  assert.doesNotMatch(renderBlock[0], /appearance: 'interaction-only'/);
});

test('Turnstile UX 5: expired-callback resets the widget via handleTurnstileExpired', () => {
  const widget = read('components/TurnstileWidget.tsx');
  assert.match(widget, /'expired-callback': handleTurnstileExpired\(resetWidget/);
  // The internal reset calls the Turnstile API with the rendered widget id.
  assert.match(widget, /window\.turnstile\.reset\(widgetIdRef\.current\)/);
  // The imperative handle (used after submissions) shares the same reset.
  assert.match(widget, /reset: resetWidget/);
});

test('Turnstile UX 6: widget still renders with sitekey + action + callback (gate unchanged)', () => {
  const widget = read('components/TurnstileWidget.tsx');
  assert.match(widget, /sitekey: SITE_KEY/);
  assert.match(widget, /\.\.\.\(action \? \{ action \} : \{\}\)/);
  assert.match(widget, /callback: \(token: string\) => callbacksRef\.current\.onToken\(token\)/);
  // Error callback behaviour is unchanged: notify the caller, no reset.
  assert.match(widget, /'error-callback': \(\) => callbacksRef\.current\.onExpire\?\.\(\)/);
  // No widget-mode or execution-mode option is set in code (mode stays
  // managed, a Cloudflare dashboard setting — never changed from here).
  assert.doesNotMatch(widget, /mode: /);
  assert.doesNotMatch(widget, /execution: /);
});

test('Turnstile UX 7: layout preconnects to challenges.cloudflare.com (Supabase preconnect intact)', () => {
  const layout = read('app/layout.tsx');
  assert.match(layout, /<link rel="preconnect" href="https:\/\/challenges\.cloudflare\.com" \/>/);
  assert.match(layout, /<link rel="preconnect" href="https:\/\/xqgjggvydcheqpjmrmgq\.supabase\.co" \/>/);
});

test('Turnstile UX 8: callers still clear their token onExpire (widget reset + caller clear = fresh token)', () => {
  const bookingPage = read('app/appointments/new/page.tsx');
  assert.match(bookingPage, /onExpire=\{\(\) => setTurnstileToken\(''\)\}/);
  const trackPage = read('app/appointments/track/page.tsx');
  assert.match(trackPage, /onExpire=\{\(\) => setTurnstileToken\(''\)\}/);
  assert.match(trackPage, /onExpire=\{\(\) => setCancelTurnstileToken\(''\)\}/);
  // All three widget instances still render with their surface action.
  assert.match(bookingPage, /action="booking"/);
  assert.match(trackPage, /action="track"/);
  assert.match(trackPage, /action="cancel-request"/);
});
