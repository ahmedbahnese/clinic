import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatClinicBookingStartDate,
  getClinicBookingDateRange,
  isBeforeClinicBookingStartDate,
} from './clinicBooking.ts';

// Ahmed 2026-12-03 11:07 EET: audiology's first bookable appointment moves
// from 2027-02-11 to 2027-02-22. The date itself lives in the live DB row
// (clinics.booking_start_date, set by supabase/migrations/
// 20261203020000_audiology_start_date_2027_02_22.sql); these tests pin the
// behaviour the code must show once that value is 2027-02-22: the date list
// starts there, and every earlier audiology date is blocked on every path.

const PLATFORM_START = '2026-12-14';
const AUDIOLOGY_START = '2027-02-22';
const OLD_AUDIOLOGY_START = '2027-02-11';

test('Audiology first bookable date is 2027-02-22 and is bookable in advance from December', () => {
  // Same rule as the GI follow-up exception day: the first date stays fixed,
  // but advance booking for it opens now — the list must already contain it
  // on 2026-12-03.
  const dates = getClinicBookingDateRange('2026-12-03', PLATFORM_START, AUDIOLOGY_START);
  assert.equal(dates[0], AUDIOLOGY_START);
  assert.equal(dates.at(-1), '2027-06-01');
  assert.equal(dates.length, 100);
});

test('Audiology window never exposes a date before 2027-02-22', () => {
  const dates = getClinicBookingDateRange('2027-01-13', PLATFORM_START, AUDIOLOGY_START);
  assert.equal(dates[0], AUDIOLOGY_START);
  assert.ok(dates.every((date) => date >= AUDIOLOGY_START));
  assert.ok(!dates.includes(OLD_AUDIOLOGY_START));
});

test('The old first date 2027-02-11 is now blocked by the server-side check', () => {
  assert.equal(isBeforeClinicBookingStartDate(OLD_AUDIOLOGY_START, AUDIOLOGY_START), true);
  assert.equal(isBeforeClinicBookingStartDate('2027-02-21', AUDIOLOGY_START), true);
  assert.equal(isBeforeClinicBookingStartDate(AUDIOLOGY_START, AUDIOLOGY_START), false);
  assert.equal(isBeforeClinicBookingStartDate('2027-02-23', AUDIOLOGY_START), false);
});

test('The new first date formats as 22/02/2027', () => {
  assert.equal(formatClinicBookingStartDate(AUDIOLOGY_START), '22/02/2027');
});

test('2027-02-22 is an audiology working day (Monday)', () => {
  // Audiology works Sat-Thu, daysOfWeek [0, 1, 2, 3, 4, 6]; a first date on
  // a non-working day would show in the list but never be bookable.
  const weekday = new Date('2027-02-22T12:00:00.000Z').getUTCDay();
  assert.equal(weekday, 1); // Monday
  assert.ok([0, 1, 2, 3, 4, 6].includes(weekday));
});
