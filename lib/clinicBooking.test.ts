import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  buildAvailableBookingDates,
  formatClinicBookingStartDate,
  getClinicBookingDateRange,
  getLatestClinicBookingDate,
  getClinicInstructionLines,
  isBeforeClinicBookingStartDate,
  isClinicDayBookable,
  isPublicOnlineBookingDate,
  SAME_DAY_PUBLIC_BOOKING_ERROR,
  splitInstructionLines,
} from './clinicBooking.ts';

const PLATFORM_START = '2026-12-14';
const AUDIOLOGY_START = '2027-02-22';

test('Audiology returns no dates while its first date is outside the 180-day window', () => {
  assert.deepEqual(
    getClinicBookingDateRange('2026-08-01', PLATFORM_START, AUDIOLOGY_START),
    []
  );
});

test('Audiology first date appears when it enters the 180-day window', () => {
  const dates = getClinicBookingDateRange('2026-08-26', PLATFORM_START, AUDIOLOGY_START);
  assert.deepEqual(dates, ['2027-02-22']);
  assert.equal(getLatestClinicBookingDate('2026-08-26'), dates.at(-1));
});

test('Audiology first date is bookable in advance from December (no creation-date gate)', () => {
  // Ahmed 2026-12-03: the first appointment stays 2027-02-22, but booking
  // for it opens now — the list must already contain it on 2026-12-03.
  const dates = getClinicBookingDateRange('2026-12-03', PLATFORM_START, AUDIOLOGY_START);
  assert.equal(dates[0], AUDIOLOGY_START);
  assert.equal(dates.at(-1), '2027-06-01');
  assert.equal(dates.length, 100);
});

test('Audiology window stays rolling and never exposes dates before the configured first date', () => {
  const dates = getClinicBookingDateRange('2027-01-13', PLATFORM_START, AUDIOLOGY_START);
  assert.equal(dates[0], AUDIOLOGY_START);
  assert.ok(dates.every((date) => date >= AUDIOLOGY_START));
  assert.equal(dates.at(-1), '2027-07-12');
});

test('Clinics without a clinic-specific date retain the existing platform date range', () => {
  const dates = getClinicBookingDateRange('2026-11-21', PLATFORM_START);
  assert.equal(dates[0], PLATFORM_START);
  assert.equal(dates.at(-1), '2027-06-12');
  assert.equal(dates.length, 181);
});

test('After launch a past day never appears, even when it was not fully booked', () => {
  // Ahmed 2026-12-15: launch day 14/12 must vanish from the list on 15/12.
  const dates = getClinicBookingDateRange('2026-12-15', PLATFORM_START);
  assert.equal(dates[0], '2026-12-15');
  assert.ok(!dates.includes('2026-12-14'));
  assert.ok(dates.every((date) => date >= '2026-12-15'));
  // The window rolls with today instead of staying anchored to launch.
  assert.equal(dates.at(-1), '2027-06-13');
});

test('A past day is not bookable; tomorrow is; today depends on clinic hours', () => {
  const hours = '08:30-14:00';
  // 2026-12-15 10:00 Cairo (UTC+2 in winter) — clinic still open.
  const morning = new Date('2026-12-15T08:00:00Z');
  assert.equal(isClinicDayBookable('2026-12-14', hours, morning), false, 'yesterday hides');
  assert.equal(isClinicDayBookable('2026-12-15', hours, morning), true, 'today before closing shows');
  assert.equal(isClinicDayBookable('2026-12-16', hours, morning), true, 'tomorrow shows');
  // 2026-12-15 13:32 Cairo — working hours (until 14:00) not over yet.
  assert.equal(isClinicDayBookable('2026-12-15', hours, new Date('2026-12-15T11:32:00Z')), true);
  // 2026-12-15 14:00 Cairo exactly — hours ended, today hides too.
  assert.equal(isClinicDayBookable('2026-12-15', hours, new Date('2026-12-15T12:00:00Z')), false);
  // Evening: today hidden, tomorrow still bookable.
  const evening = new Date('2026-12-15T18:00:00Z');
  assert.equal(isClinicDayBookable('2026-12-15', hours, evening), false);
  assert.equal(isClinicDayBookable('2026-12-16', hours, evening), true);
  // Unparsable hours fall back to the verified 14:00 closing.
  assert.equal(isClinicDayBookable('2026-12-15', '', evening), false);
  assert.equal(isClinicDayBookable('not-a-date', hours, morning), false);
});

test('The server-side minimum-date check blocks earlier days but allows the first and later days', () => {
  assert.equal(isBeforeClinicBookingStartDate('2027-02-10', AUDIOLOGY_START), true);
  assert.equal(isBeforeClinicBookingStartDate(AUDIOLOGY_START, AUDIOLOGY_START), false);
  assert.equal(isBeforeClinicBookingStartDate('2027-02-23', AUDIOLOGY_START), false);
  assert.equal(isBeforeClinicBookingStartDate('2027-02-10'), false);
});

test('The start date is formatted in Egyptian day/month/year order', () => {
  assert.equal(formatClinicBookingStartDate(AUDIOLOGY_START), '22/02/2027');
  assert.equal(formatClinicBookingStartDate('not-a-date'), '');
});

test('The 5-years-and-older service omits only the first instruction and keeps order', () => {
  const instructions = [
    '1. شرط العمر.',
    '2. خلو الطفل من البرد.',
    '3. التحضير ليلة الاختبار.',
    '4. غسل الرأس.',
    '5. الحضور الساعة 8:30.',
    '6. إحضار كلورال هيدرات 10% إذا قرر الطبيب استخدامه، ويُعطى فقط تحت إشراف طبي.',
  ].join('\n');

  assert.deepEqual(getClinicInstructionLines(instructions, true), instructions.split('\n').slice(1));
  assert.deepEqual(getClinicInstructionLines(instructions, false), instructions.split('\n'));
  assert.match(getClinicInstructionLines(instructions, true)[4], /كلورال هيدرات 10%/);
});

test('splitInstructionLines splits on single and double newlines and drops empty lines', () => {
  assert.deepEqual(
    splitInstructionLines('1. الحضور الساعة 8:30.\n\n2. خلو الطفل من البرد.\n\n\n3. إيقاظ الطفل مبكرًا.'),
    ['1. الحضور الساعة 8:30.', '2. خلو الطفل من البرد.', '3. إيقاظ الطفل مبكرًا.']
  );
  assert.deepEqual(
    splitInstructionLines('  1. أول بند.\n2. ثاني بند.  \n'),
    ['1. أول بند.', '2. ثاني بند.']
  );
});

test('splitInstructionLines splits flat numbered text into separate items', () => {
  // The audiology ABR service lost its line breaks in a CMS edit: the items
  // arrive concatenated ("...سنوات.2. ...") and must still render vertically.
  assert.deepEqual(
    splitInstructionLines('1. يشترط أن يكون العمر أكبر من 3 شهور ونصف. 2. يجب التأكد من عدم وجود كحة. 3. ليلة الاختبار: نوم الطفل الساعة 12 مساءً.'),
    [
      '1. يشترط أن يكون العمر أكبر من 3 شهور ونصف.',
      '2. يجب التأكد من عدم وجود كحة.',
      '3. ليلة الاختبار: نوم الطفل الساعة 12 مساءً.',
    ]
  );
  assert.deepEqual(
    splitInstructionLines('1) أول بند. 2) ثاني بند.'),
    ['1) أول بند.', '2) ثاني بند.']
  );
});

test('splitInstructionLines leaves a single unnumbered sentence unchanged', () => {
  assert.deepEqual(
    splitInstructionLines('الحضور الساعة 8:30 صباحًا أمام عيادة القلب بالدور الرابع.'),
    ['الحضور الساعة 8:30 صباحًا أمام عيادة القلب بالدور الرابع.']
  );
  assert.deepEqual(splitInstructionLines(''), []);
});

test('splitInstructionLines never splits on times, ages or percentages', () => {
  const flat = '1. الحضور الساعة 8:30 صباحًا. 2. إيقاظ الطفل الساعة 12 مساءً. 3. إحضار كلورال هيدرات 10% إذا قرر الطبيب.';
  assert.deepEqual(splitInstructionLines(flat), [
    '1. الحضور الساعة 8:30 صباحًا.',
    '2. إيقاظ الطفل الساعة 12 مساءً.',
    '3. إحضار كلورال هيدرات 10% إذا قرر الطبيب.',
  ]);
  // No numbered markers at all: times and percentages stay inside one line.
  assert.deepEqual(
    splitInstructionLines('الحضور الساعة 8:30 صباحًا وإحضار كلورال هيدرات 10% للأطفال من 6 شهور حتى 3 سنوات.'),
    ['الحضور الساعة 8:30 صباحًا وإحضار كلورال هيدرات 10% للأطفال من 6 شهور حتى 3 سنوات.']
  );
});

test('getClinicInstructionLines hides the first age rule in flat numbered text too', () => {
  const flat = '1. شرط العمر أكبر من 3 شهور. 2. خلو الطفل من البرد. 3. التحضير ليلة الاختبار.';
  assert.deepEqual(getClinicInstructionLines(flat, true), [
    '2. خلو الطفل من البرد.',
    '3. التحضير ليلة الاختبار.',
  ]);
  assert.deepEqual(getClinicInstructionLines(flat, false), [
    '1. شرط العمر أكبر من 3 شهور.',
    '2. خلو الطفل من البرد.',
    '3. التحضير ليلة الاختبار.',
  ]);
});

// Same-day booking is staff walk-in only (Ahmed 2026-12-16): the public
// online booking never offers or accepts today for any clinic/service.
test('Public online booking: today is never offered, tomorrow is', () => {
  // 2026-12-15 10:00 Cairo (UTC+2 in winter) — clinic still open, yet
  // today must not be a public date.
  const morning = new Date('2026-12-15T08:00:00Z');
  assert.equal(isPublicOnlineBookingDate('2026-12-14', morning), false, 'yesterday hidden');
  assert.equal(isPublicOnlineBookingDate('2026-12-15', morning), false, 'today hidden even during hours');
  assert.equal(isPublicOnlineBookingDate('2026-12-16', morning), true, 'tomorrow offered');
  // Evening of the same day: unchanged.
  const evening = new Date('2026-12-15T18:00:00Z');
  assert.equal(isPublicOnlineBookingDate('2026-12-15', evening), false);
  assert.equal(isPublicOnlineBookingDate('2026-12-16', evening), true);
  // Cairo midnight boundary: 22:30Z is already 2026-12-16 in Cairo, so
  // the 16th becomes "today" and drops out; the 17th is the first date.
  const afterCairoMidnight = new Date('2026-12-15T22:30:00Z');
  assert.equal(isPublicOnlineBookingDate('2026-12-16', afterCairoMidnight), false);
  assert.equal(isPublicOnlineBookingDate('2026-12-17', afterCairoMidnight), true);
  assert.equal(isPublicOnlineBookingDate('not-a-date', morning), false);
});

test('Public date list starts at the next working day, never today', () => {
  // Neuro works Saturday only; on Saturday 2026-12-19 (10:00 Cairo) the
  // public list must start the FOLLOWING Saturday, not today.
  const saturdayMorning = new Date('2026-12-19T08:00:00Z');
  const range = getClinicBookingDateRange('2026-12-19', PLATFORM_START);
  const saturdays = range.filter(
    (dateStr) =>
      new Date(`${dateStr}T12:00:00Z`).getUTCDay() === 6 &&
      isPublicOnlineBookingDate(dateStr, saturdayMorning)
  );
  assert.equal(saturdays[0], '2026-12-26');
  assert.ok(!saturdays.includes('2026-12-19'));
});

test('Staff walk-in still lists today, including an exception day falling today', () => {
  // Tuesday 2026-12-15, 10:00 Cairo — GI works Tue/Sat.
  const now = new Date('2026-12-15T08:00:00Z');
  const giClinic = { daysOfWeek: [2, 6], maxDailySlots: 40, workingHours: '08:30-14:00' };
  const regular = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    platformStartDate: PLATFORM_START,
    now,
  });
  assert.equal(regular[0].dateStr, '2026-12-15', 'walk-in keeps today during hours');
  // An exceptionOnly service whose exception day IS today: staff list
  // shows it (exception capacity governs), public predicate hides it.
  const exceptionToday = buildAvailableBookingDates({
    clinic: giClinic,
    service: {
      id: 'gi-follow-up',
      exceptionOnly: true,
      exceptions: [{ exceptionDate: '2026-12-15', exceptionCapacity: 200 }],
    },
    platformStartDate: PLATFORM_START,
    now,
  });
  assert.deepEqual(exceptionToday.map((d) => d.dateStr), ['2026-12-15']);
  assert.equal(isPublicOnlineBookingDate('2026-12-15', now), false);
});

test('Public page and submit action enforce same-day staff-only; walk-in path untouched', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const page = readFileSync(path.join(root, 'app/appointments/new/page.tsx'), 'utf8');
  // All three public date-list sites (exception-only, regular range,
  // distant exception) use the strict public predicate.
  assert.equal(page.match(/isPublicOnlineBookingDate\(/g)?.length, 3);
  assert.ok(!page.includes('isClinicDayBookable('), 'public page must not offer today during hours');
  const actions = readFileSync(path.join(root, 'app/appointments/new/actions.ts'), 'utf8');
  assert.ok(actions.includes('data.appointmentDate === getTodayCairoDateString()'));
  assert.ok(actions.includes('SAME_DAY_PUBLIC_BOOKING_ERROR'));
  assert.ok(
    actions.indexOf('SAME_DAY_PUBLIC_BOOKING_ERROR') <
      actions.indexOf('appointmentStore.createAppointment'),
    'same-day rejection happens before any booking is created'
  );
  assert.match(SAME_DAY_PUBLIC_BOOKING_ERROR, /الحجز الإلكتروني يبدأ من الغد/);
  // Staff walk-in route: still same-day, no public gate added.
  const walkIn = readFileSync(path.join(root, 'app/api/appointments/walk-in/route.ts'), 'utf8');
  assert.ok(walkIn.includes('isWalkIn: true'));
  assert.ok(!walkIn.includes('SAME_DAY_PUBLIC_BOOKING_ERROR'));
  assert.ok(!walkIn.includes('isPublicOnlineBookingDate'));
});
