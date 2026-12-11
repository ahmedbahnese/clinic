import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  bookingPushKindForTransition,
  buildBookingPushPayload,
  decideLinkValidation,
  isStalePushStatus,
  isSupportedPushEndpoint,
  normalizeLinkBookingInput,
  reminderLogKey,
  selectReminderCandidates,
  tomorrowCairoDateString,
} from './bookingPushLogic.ts';

// Booking push notifications (Ahmed 2026-12-11): confirmation, cancellation,
// transfer, and a 21:00 Cairo day-before reminder to the patient's own
// device. The subscription auto-links when notifications were already
// enabled on the booking device; otherwise the receipt screen offers
// one-tap enable+link. Payloads carry clinic/service/date only.

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const details = {
  referenceNumber: 'BSCH-1234',
  phoneNumber: '01012345678',
  clinicName: 'عيادة الجهاز الهضمي',
  serviceName: 'كشف أول مرة',
  appointmentDate: '2026-12-19',
};

test('booking push payload: titles for all four kinds', () => {
  assert.equal(buildBookingPushPayload('confirmed', details).title, 'تم تأكيد حجزك');
  assert.equal(buildBookingPushPayload('cancelled', details).title, 'تم إلغاء حجزك');
  assert.equal(buildBookingPushPayload('transferred', details).title, 'تم تحويل حجزك');
  assert.equal(buildBookingPushPayload('reminder', details).title, 'تذكير بموعدك غدًا');
});

test('booking push payload: body is clinic/service/Arabic date only, no identifiers', () => {
  for (const kind of ['confirmed', 'cancelled', 'transferred', 'reminder'] as const) {
    const payload = buildBookingPushPayload(kind, details);
    assert.ok(payload.body.includes('عيادة الجهاز الهضمي'), kind);
    assert.ok(payload.body.includes('كشف أول مرة'), kind);
    assert.ok(payload.body.includes('19 ديسمبر 2026'), kind);
    assert.ok(!payload.body.includes('01012345678'), `phone leaked in ${kind}`);
    assert.ok(!payload.body.includes('BSCH-1234'), `reference leaked in ${kind}`);
    assert.ok(!/\b01[0125]\d{8}\b/.test(payload.body), kind);
    assert.ok(!/\b\d{14}\b/.test(payload.body), kind);
    assert.ok(!payload.title.includes('BSCH'), kind);
  }
});

test('booking push payload: tap-through is the track deep link', () => {
  const payload = buildBookingPushPayload('confirmed', details);
  assert.equal(payload.url, '/appointments/track?phone=01012345678&ref=BSCH-1234');
});

test('booking push payload: missing service name stays clean', () => {
  const payload = buildBookingPushPayload('reminder', { ...details, serviceName: null });
  assert.ok(payload.body.startsWith('عيادة الجهاز الهضمي — '));
  assert.ok(!payload.body.includes('—  —'));
});

test('transition detection: only into CONFIRMED/CANCELLED notifies', () => {
  assert.equal(bookingPushKindForTransition('PENDING_REVIEW', 'CONFIRMED'), 'confirmed');
  assert.equal(bookingPushKindForTransition('CONFIRMED', 'CANCELLED'), 'cancelled');
  assert.equal(bookingPushKindForTransition('PENDING_REVIEW', 'CANCELLED'), 'cancelled');
  assert.equal(bookingPushKindForTransition('CONFIRMED', 'CONFIRMED'), null);
  assert.equal(bookingPushKindForTransition('CANCELLED', 'CANCELLED'), null);
  assert.equal(bookingPushKindForTransition('CONFIRMED', 'CHECKED_IN'), null);
  assert.equal(bookingPushKindForTransition('CONFIRMED', 'COMPLETED'), null);
  assert.equal(bookingPushKindForTransition(undefined, 'CONFIRMED'), 'confirmed');
  assert.equal(bookingPushKindForTransition('CONFIRMED', undefined), null);
});

test('stale push statuses are exactly 404/410', () => {
  assert.equal(isStalePushStatus(404), true);
  assert.equal(isStalePushStatus(410), true);
  assert.equal(isStalePushStatus(201), false);
  assert.equal(isStalePushStatus(500), false);
  assert.equal(isStalePushStatus(undefined), false);
});

test('endpoint allowlist matches real push services only', () => {
  assert.equal(isSupportedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(isSupportedPushEndpoint('https://web.push.apple.com/Q123'), true);
  assert.equal(isSupportedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'), true);
  assert.equal(isSupportedPushEndpoint('https://evil.example.com/push'), false);
  assert.equal(isSupportedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), false);
  assert.equal(isSupportedPushEndpoint('not a url'), false);
  assert.equal(isSupportedPushEndpoint(undefined), false);
});

test('link input normalization: reference uppercased, phone normalized', () => {
  const input = normalizeLinkBookingInput({
    referenceNumber: '  bsch-1234 ',
    phoneNumber: '+20 101 234 5678',
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  });
  assert.deepEqual(input, {
    ok: true,
    referenceNumber: 'BSCH-1234',
    phoneNumber: '01012345678',
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  });
});

test('link input normalization: every shape problem is a plain failure', () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
  assert.equal(normalizeLinkBookingInput(null).ok, false);
  assert.equal(normalizeLinkBookingInput({}).ok, false);
  assert.equal(normalizeLinkBookingInput({ referenceNumber: '', phoneNumber: '01012345678', endpoint }).ok, false);
  assert.equal(normalizeLinkBookingInput({ referenceNumber: 'BSCH-1', phoneNumber: '123', endpoint }).ok, false);
  assert.equal(normalizeLinkBookingInput({ referenceNumber: 'BSCH-1', phoneNumber: '01012345678', endpoint: 'https://evil.example.com/x' }).ok, false);
});

test('link validation requires appointment + phone match + stored endpoint', () => {
  assert.equal(decideLinkValidation({ appointmentFound: true, phoneMatches: true, endpointFound: true }), true);
  assert.equal(decideLinkValidation({ appointmentFound: false, phoneMatches: true, endpointFound: true }), false);
  assert.equal(decideLinkValidation({ appointmentFound: true, phoneMatches: false, endpointFound: true }), false);
  assert.equal(decideLinkValidation({ appointmentFound: true, phoneMatches: true, endpointFound: false }), false);
});

test('tomorrow in Cairo, including month/year boundaries', () => {
  // 2026-12-11 19:30 UTC = 21:30 Cairo (winter, UTC+2).
  assert.equal(tomorrowCairoDateString(new Date('2026-12-11T19:30:00Z')), '2026-12-12');
  assert.equal(tomorrowCairoDateString(new Date('2026-12-31T19:30:00Z')), '2027-01-01');
  assert.equal(tomorrowCairoDateString(new Date('2026-01-31T19:30:00Z')), '2026-02-01');
});

test('reminder selection: confirmed + tomorrow + not already logged, deduped', () => {
  const candidates = [
    { referenceNumber: 'BSCH-1', appointmentDate: '2026-12-12', status: 'CONFIRMED' },
    { referenceNumber: 'BSCH-2', appointmentDate: '2026-12-12', status: 'PENDING_REVIEW' },
    { referenceNumber: 'BSCH-3', appointmentDate: '2026-12-13', status: 'CONFIRMED' },
    { referenceNumber: 'BSCH-4', appointmentDate: '2026-12-12', status: 'CANCELLED' },
    { referenceNumber: 'BSCH-5', appointmentDate: '2026-12-12', status: 'CONFIRMED' },
    { referenceNumber: 'BSCH-1', appointmentDate: '2026-12-12', status: 'CONFIRMED' },
  ];
  const logged = new Set([reminderLogKey('BSCH-5', '2026-12-12')]);
  const selected = selectReminderCandidates(candidates, '2026-12-12', logged);
  assert.deepEqual(selected.map((c) => c.referenceNumber), ['BSCH-1']);
});

test('source: hooks wired into status/cancel/review/transfer routes', () => {
  const status = read('app/api/appointments/[id]/status/route.ts');
  assert.ok(status.includes('notifyBookingStatusTransition(previousStatus, result.appointment)'));
  const cancel = read('app/api/appointments/[id]/cancel/route.ts');
  assert.ok(cancel.includes('notifyBookingStatusTransition(before.status'));
  const review = read('app/api/staff/cancellation-requests/[id]/review/route.ts');
  assert.ok(review.includes("decision === 'APPROVED'"));
  assert.ok(review.includes('notifyCancellationApprovedPush(id)'));
  const transfer = read('app/api/appointments/[id]/transfer/route.ts');
  assert.ok(transfer.includes("sendBookingPush('transferred', result.appointment)"));
});

test('source: push helper never throws into callers', () => {
  const helper = read('lib/bookingPush.ts');
  assert.ok(!helper.includes('throw new'), 'helper must not throw');
  assert.ok(helper.includes('isStalePushStatus(statusCode)'));
  assert.ok(helper.includes("from('web_push_subscriptions').delete()"));
});

test('source: reminder dedup inserts the log before delivering', () => {
  const helper = read('lib/bookingPush.ts');
  const runSection = helper.slice(helper.indexOf('runBookingReminders'));
  const insertAt = runSection.indexOf("from('booking_reminder_log')\n        .insert(");
  const deliverAt = runSection.indexOf('deliverToSubscriptions(subscriptions, payload');
  assert.ok(insertAt >= 0 && deliverAt > insertAt, 'log insert must precede delivery');
});

test('source: link endpoint generic error, rate limited, no Turnstile', () => {
  const route = read('app/api/notifications/link-booking/route.ts');
  assert.ok(route.includes('GENERIC_ERROR'));
  assert.ok(route.includes('checkRateLimit'));
  assert.ok(route.includes('decideLinkValidation'));
  assert.ok(route.includes('ignoreDuplicates: true'));
  assert.ok(!route.includes('verifyTurnstileToken'));
  assert.ok(!/from '[^']*turnstile/i.test(route));
});

test('source: migration is additive, RLS service-role only, dedup keys', () => {
  const migration = read('supabase/migrations/20261211010000_booking_push_links.sql');
  assert.ok(migration.includes('CREATE TABLE IF NOT EXISTS public.booking_push_links'));
  assert.ok(migration.includes('CREATE TABLE IF NOT EXISTS public.booking_reminder_log'));
  assert.ok(migration.includes('UNIQUE (reference_number, endpoint)'));
  assert.ok(migration.includes('PRIMARY KEY (reference_number, appointment_date)'));
  assert.ok(migration.includes('ON DELETE CASCADE'));
  assert.equal(migration.split('ENABLE ROW LEVEL SECURITY').length - 1, 2);
  assert.equal(migration.split('REVOKE ALL').length - 1, 2);
  assert.equal(migration.split('GRANT ALL').length - 1, 2);
  assert.ok(!/DROP TABLE|DELETE FROM|UPDATE public\./.test(migration));
});

test('source: second daily cron at 19:00 UTC, retention untouched', () => {
  const vercel = JSON.parse(read('vercel.json'));
  assert.deepEqual(vercel.crons, [
    { path: '/api/cron/retention', schedule: '15 3 * * *' },
    { path: '/api/cron/booking-reminders', schedule: '0 19 * * *' },
  ]);
  const cronRoute = read('app/api/cron/booking-reminders/route.ts');
  assert.ok(cronRoute.includes('CRON_SECRET'));
  assert.ok(cronRoute.includes('runBookingReminders'));
});

test('source: receipt auto-links when subscribed, one-tap card otherwise', () => {
  const component = read('components/BookingPushOptIn.tsx');
  assert.ok(component.includes("current === 'subscribed'"));
  assert.ok(component.includes('linkCurrentSubscriptionToBooking'));
  assert.ok(component.includes('فعّل الإشعارات ليصلك تأكيد الحجز'));
  assert.ok(component.includes('no-print'));
  const page = read('app/appointments/new/page.tsx');
  assert.ok(page.includes('<BookingPushOptIn'));
  assert.ok(page.includes('referenceNumber={confirmedAppointment.referenceNumber}'));
});
