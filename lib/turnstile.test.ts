import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyTurnstileToken } from './turnstile.ts';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

interface FetchCall {
  url: string;
  init: RequestInit;
}

function makeFetchStub(outcome: Record<string, unknown> | Error, calls: FetchCall[]) {
  return async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (outcome instanceof Error) throw outcome;
    return {
      ok: true,
      json: async () => outcome,
    } as unknown as Response;
  };
}

const prevEnv: Record<string, string | undefined> = {};
const prevFetch = globalThis.fetch;

function setProdEnv() {
  prevEnv.NODE_ENV = process.env.NODE_ENV;
  prevEnv.TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY;
  prevEnv.TURNSTILE_HOSTNAMES = process.env.TURNSTILE_HOSTNAMES;
  (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
  process.env.TURNSTILE_SECRET_KEY = 'test_prod_turnstile_secret';
  delete process.env.TURNSTILE_HOSTNAMES;
}

function restoreEnv() {
  (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv.NODE_ENV;
  if (prevEnv.TURNSTILE_SECRET_KEY === undefined) delete process.env.TURNSTILE_SECRET_KEY;
  else process.env.TURNSTILE_SECRET_KEY = prevEnv.TURNSTILE_SECRET_KEY;
  if (prevEnv.TURNSTILE_HOSTNAMES === undefined) delete process.env.TURNSTILE_HOSTNAMES;
  else process.env.TURNSTILE_HOSTNAMES = prevEnv.TURNSTILE_HOSTNAMES;
  globalThis.fetch = prevFetch;
}

test('Turnstile 1: siteverify success with matching action + hostname passes, with 10s timeout signal', async () => {
  setProdEnv();
  try {
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub(
      { success: true, action: 'booking', hostname: 'www.bsch-clinic.com' },
      calls
    ) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('valid-token-123', '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, SITEVERIFY_URL);
    assert.equal(calls[0].init.method, 'POST');
    assert.ok(
      calls[0].init.signal instanceof AbortSignal,
      'siteverify must carry an AbortSignal (10s timeout)'
    );
    const body = new URLSearchParams(calls[0].init.body as string);
    assert.equal(body.get('secret'), 'test_prod_turnstile_secret');
    assert.equal(body.get('response'), 'valid-token-123');
    assert.equal(body.get('remoteip'), '1.2.3.4');
  } finally {
    restoreEnv();
  }
});

test('Turnstile 2: action mismatch is rejected (a token from one surface cannot be reused)', async () => {
  setProdEnv();
  try {
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub(
      { success: true, action: 'track', hostname: 'www.bsch-clinic.com' },
      calls
    ) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('valid-token-123', '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, false);
    assert.match(res.error || '', /إعادة المحاولة/);
  } finally {
    restoreEnv();
  }
});

test('Turnstile 3: hostname outside the allowlist is rejected', async () => {
  setProdEnv();
  try {
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub(
      { success: true, action: 'booking', hostname: 'evil.example.com' },
      calls
    ) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('valid-token-123', '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, false);
    assert.match(res.error || '', /إعادة المحاولة/);
  } finally {
    restoreEnv();
  }
});

test('Turnstile 4: apex hostname bsch-clinic.com is accepted (production default allowlist)', async () => {
  setProdEnv();
  try {
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub(
      { success: true, action: 'booking', hostname: 'bsch-clinic.com' },
      calls
    ) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('valid-token-123', '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, true);
  } finally {
    restoreEnv();
  }
});

test('Turnstile 5: siteverify success:false is rejected', async () => {
  setProdEnv();
  try {
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub(
      { success: false, 'error-codes': ['invalid-input-response'] },
      calls
    ) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('stale-token', '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, false);
  } finally {
    restoreEnv();
  }
});

test('Turnstile 6: network error / timeout fails closed (no exception escapes)', async () => {
  setProdEnv();
  try {
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub(new Error('fetch failed'), calls) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('valid-token-123', '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, false);
    assert.match(res.error || '', /تعذر الاتصال/);
  } finally {
    restoreEnv();
  }
});

test('Turnstile 7: token over 2048 chars is rejected without calling siteverify', async () => {
  setProdEnv();
  try {
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub({ success: true }, calls) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('x'.repeat(2049), '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, false);
    assert.equal(calls.length, 0, 'oversized token must not reach siteverify');
  } finally {
    restoreEnv();
  }
});

test('Turnstile 8: hostname check is skipped in non-production (preview URLs vary)', async () => {
  prevEnv.NODE_ENV = process.env.NODE_ENV;
  prevEnv.TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY;
  prevEnv.TURNSTILE_HOSTNAMES = process.env.TURNSTILE_HOSTNAMES;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'test';
    process.env.TURNSTILE_SECRET_KEY = 'test_secret';
    delete process.env.TURNSTILE_HOSTNAMES;
    const calls: FetchCall[] = [];
    globalThis.fetch = makeFetchStub(
      { success: true, action: 'booking', hostname: 'some-preview.vercel.app' },
      calls
    ) as unknown as typeof fetch;
    const res = await verifyTurnstileToken('valid-token-123', '1.2.3.4', { action: 'booking' });
    assert.equal(res.success, true);
  } finally {
    restoreEnv();
  }
});

test('Turnstile 9: server gates require verification whenever the widget is live (site key set)', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  // Booking action: gate is the SITE key (not both keys) + action 'booking'.
  // A site-key-only production state must fail closed via verifyTurnstileToken,
  // never silently skip verification.
  const actions = read('app/appointments/new/actions.ts');
  assert.match(actions, /if \(process\.env\.NEXT_PUBLIC_TURNSTILE_SITE_KEY\)/);
  assert.match(actions, /verifyTurnstileToken\(data\.turnstileToken, clientIp, \{ action: 'booking' \}\)/);
  assert.doesNotMatch(actions, /TURNSTILE_SECRET_KEY && process\.env\.NEXT_PUBLIC_TURNSTILE_SITE_KEY/);

  // Track route: gate on site key + action 'track' (no token-omission bypass).
  const trackRoute = read('app/api/appointments/track/route.ts');
  assert.match(trackRoute, /if \(process\.env\.NEXT_PUBLIC_TURNSTILE_SITE_KEY\)/);
  assert.match(trackRoute, /verifyTurnstileToken\(turnstileToken, clientIp, \{ action: 'track' \}\)/);

  // Cancel-request route: gate on site key + action 'cancel-request'.
  const cancelRoute = read('app/api/appointments/cancel-request/route.ts');
  assert.match(cancelRoute, /if \(process\.env\.NEXT_PUBLIC_TURNSTILE_SITE_KEY\)/);
  assert.match(cancelRoute, /verifyTurnstileToken\(turnstileToken, clientIp, \{ action: 'cancel-request' \}\)/);

  // Widget passes the per-surface action through to turnstile.render.
  const widget = read('components/TurnstileWidget.tsx');
  assert.match(widget, /\.\.\.\(action \? \{ action \} : \{\}\)/);
  assert.match(widget, /reset: \(\) =>/);

  // Booking + track pages render the widget with their surface action and
  // reset it after submission (single-use tokens).
  const bookingPage = read('app/appointments/new/page.tsx');
  assert.match(bookingPage, /action="booking"/);
  assert.match(bookingPage, /turnstileWidgetRef\.current\?\.reset\(\)/);
  const trackPage = read('app/appointments/track/page.tsx');
  assert.match(trackPage, /action="track"/);
  assert.match(trackPage, /action="cancel-request"/);
  assert.match(trackPage, /cancelTurnstileWidgetRef\.current\?\.reset\(\)/);
});
