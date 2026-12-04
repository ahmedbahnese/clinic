import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Direct-booking route removal (Ahmed 2026-12-04): POST /api/appointments
// was a public, un-rate-limited endpoint that created real bookings through
// appointmentStore.createAppointment with NO Turnstile check, NO auth and
// NO rate limit — a bot could POST a booking straight to it and bypass the
// Turnstile gate on the real booking flow entirely. Nothing in the site
// ever called it: the booking form uses the server action
// app/appointments/new/actions.ts (Turnstile-gated, action 'booking'),
// walk-in uses the separate staff-authenticated route
// app/api/appointments/walk-in/route.ts, and transfer uses
// app/api/appointments/[id]/transfer/route.ts. Deleting the single route
// file closes the hole; these tests pin it as gone and pin the real flows
// as untouched.

const root = process.cwd();
const exists = (p: string) => fs.existsSync(path.join(root, p));
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

test('direct booking route is gone: app/api/appointments/route.ts does not exist', () => {
  assert.equal(
    exists('app/api/appointments/route.ts'),
    false,
    'POST /api/appointments must not exist — it bypassed Turnstile with no auth and no rate limit',
  );
});

test('sibling appointment routes are untouched', () => {
  for (const p of [
    'app/api/appointments/track/route.ts',
    'app/api/appointments/cancel-request/route.ts',
    'app/api/appointments/walk-in/route.ts',
    'app/api/appointments/[id]/transfer/route.ts',
  ]) {
    assert.equal(exists(p), true, `${p} must still exist`);
  }
});

test('no source file calls the bare /api/appointments collection path', () => {
  // Any fetch('/api/appointments') (or double/backtick quotes) would 404
  // now; the sibling routes are called with their sub-path, so they use
  // '/api/appointments/<sub-path>' and must not match this check.
  const hits: string[] = [];
  const scan = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['node_modules', '.next', '.git'].includes(entry.name)) continue;
        scan(full);
        continue;
      }
      if (!/\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
      if (full.endsWith('.test.ts') || full.endsWith('.test.tsx')) continue;
      const src = fs.readFileSync(full, 'utf8');
      if (/(["'`])\/api\/appointments\1/.test(src)) hits.push(path.relative(root, full));
    }
  };
  for (const dir of ['app', 'components', 'lib', 'services']) scan(path.join(root, dir));
  assert.deepEqual(hits, [], 'no caller of the deleted bare collection endpoint may remain');
});

test('the real booking flow is intact and still Turnstile-gated', () => {
  const actions = read('app/appointments/new/actions.ts');
  assert.match(actions, /verifyTurnstileToken\(data\.turnstileToken, clientIp, \{ action: 'booking' \}\)/);
  assert.match(actions, /appointmentStore\.createAppointment\(/);
  assert.match(actions, /if \(process\.env\.NEXT_PUBLIC_TURNSTILE_SITE_KEY\)/);
});

test('walk-in and transfer routes are intact and still staff-gated', () => {
  const walkIn = read('app/api/appointments/walk-in/route.ts');
  assert.match(walkIn, /401/);
  assert.match(walkIn, /403/);
  assert.match(walkIn, /appointmentStore\.createAppointment\(/);
  const transfer = read('app/api/appointments/[id]/transfer/route.ts');
  assert.match(transfer, /appointmentStore\.transferClinic\(/);
  assert.match(transfer, /AuthService\.verifySession\(/);
});
