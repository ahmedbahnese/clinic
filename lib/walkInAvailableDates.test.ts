import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAvailableBookingDates } from './clinicBooking.ts';

// Walk-in (quick reception) available dates — Ahmed 2026-12-15: the walk-in
// form must show available days with the SAME rules as normal booking and
// hide full/past days; an exception day on a weekly day off must be
// bookable instead of rejected by the old blind working-days check.

const PLATFORM_START = '2026-12-14';
// Tuesday 2026-12-15, 10:00 Cairo (UTC+2) — inside clinic hours.
const NOW = new Date('2026-12-15T08:00:00Z');
// Same day after closing (15:00 Cairo).
const NOW_AFTER_HOURS = new Date('2026-12-15T13:00:00Z');

// GI clinic: works Tuesday (2) and Saturday (6), 40/day.
const giClinic = {
  daysOfWeek: [2, 6],
  maxDailySlots: 40,
  workingHours: '08:30-14:00',
};

const giFollowUp = {
  id: 'gi-follow-up',
  maxDailyCapacity: 40,
  exceptionOnly: true,
  exceptions: [{ exceptionDate: '2027-02-22', exceptionCapacity: 200 }],
};

test('exceptionOnly service: exception day on a weekly day off is listed', () => {
  // 2027-02-22 is a Monday; GI works Tue/Sat — the old walk-in check
  // rejected exactly this day.
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: giFollowUp,
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.deepEqual(dates.map((d) => d.dateStr), ['2027-02-22']);
  assert.equal(dates[0].maxCapacity, 200);
  assert.equal(dates[0].hasServiceException, true);
  assert.match(dates[0].label, /تشغيل استثنائي/);
});

test('exceptionOnly service: legacy exception_date column also works', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: {
      id: 'gi-follow-up',
      exceptionOnly: true,
      exceptionDate: '2027-02-22',
      exceptionCapacity: 200,
    },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.deepEqual(dates.map((d) => d.dateStr), ['2027-02-22']);
});

test('past exception day hides even when not full', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: {
      id: 'gi-follow-up',
      exceptionOnly: true,
      exceptions: [{ exceptionDate: '2026-12-14', exceptionCapacity: 200 }],
    },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.deepEqual(dates, []);
});

test('exception day hides only at the exception capacity, not the clinic cap', () => {
  const base = {
    clinic: giClinic,
    service: giFollowUp,
    platformStartDate: PLATFORM_START,
    now: NOW,
  };
  // 41 follow-up bookings (> clinic 40) — still visible: exception cap rules.
  const visible = buildAvailableBookingDates({
    ...base,
    counts: { '2027-02-22': { clinicBooked: 41, services: { 'gi-follow-up': 41 } } },
  });
  assert.deepEqual(visible.map((d) => d.dateStr), ['2027-02-22']);
  // 200 booked — full, hides.
  const hidden = buildAvailableBookingDates({
    ...base,
    counts: { '2027-02-22': { clinicBooked: 200, services: { 'gi-follow-up': 200 } } },
  });
  assert.deepEqual(hidden, []);
});

test('regular service: working days only, past days absent, today during hours stays', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.ok(dates.length > 0);
  assert.equal(dates[0].dateStr, '2026-12-15'); // today, Tuesday, during hours
  assert.ok(dates.every((d) => d.dateStr >= '2026-12-15'));
  assert.ok(
    dates.every((d) => [2, 6].includes(new Date(`${d.dateStr}T12:00:00Z`).getUTCDay()))
  );
});

test('regular service: today hides after clinic hours', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    platformStartDate: PLATFORM_START,
    now: NOW_AFTER_HOURS,
  });
  assert.ok(!dates.some((d) => d.dateStr === '2026-12-15'));
  assert.equal(dates[0].dateStr, '2026-12-19'); // next Saturday
});

test('regular service: full day hides, freed day reappears', () => {
  const base = {
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    platformStartDate: PLATFORM_START,
    now: NOW,
  };
  const full = buildAvailableBookingDates({
    ...base,
    counts: { '2026-12-15': { clinicBooked: 40, services: { 'gi-first': 40 } } },
  });
  assert.ok(!full.some((d) => d.dateStr === '2026-12-15'));
  const freed = buildAvailableBookingDates({
    ...base,
    counts: { '2026-12-15': { clinicBooked: 39, services: { 'gi-first': 39 } } },
  });
  assert.ok(freed.some((d) => d.dateStr === '2026-12-15'));
});

test('schedule exceptions: closure hides a working day, extra opening adds a day off', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    schedules: [
      { scheduleDate: '2026-12-19', isClosed: true }, // Saturday closure
      { scheduleDate: '2026-12-16', isClosed: false, maxCapacity: 10 }, // Wednesday extra opening
    ],
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.ok(!dates.some((d) => d.dateStr === '2026-12-19'));
  const extra = dates.find((d) => d.dateStr === '2026-12-16');
  assert.ok(extra);
  assert.equal(extra.maxCapacity, 10);
  assert.equal(extra.isException, true);
});

test('service exception on a day off joins the regular list', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: {
      id: 'gi-first',
      maxDailyCapacity: 40,
      exceptions: [{ exceptionDate: '2026-12-21', exceptionCapacity: 25 }], // Monday
    },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  const exceptionDay = dates.find((d) => d.dateStr === '2026-12-21');
  assert.ok(exceptionDay);
  assert.equal(exceptionDay.maxCapacity, 25);
  assert.equal(exceptionDay.hasServiceException, true);
});

test('walk-in-only service: today only during hours, nothing after hours or when closed', () => {
  const service = { id: 'direct', isWalkInOnly: true };
  const during = buildAvailableBookingDates({
    clinic: giClinic,
    service,
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.deepEqual(during.map((d) => d.dateStr), ['2026-12-15']);
  const after = buildAvailableBookingDates({
    clinic: giClinic,
    service,
    platformStartDate: PLATFORM_START,
    now: NOW_AFTER_HOURS,
  });
  assert.deepEqual(after, []);
  const closed = buildAvailableBookingDates({
    clinic: giClinic,
    service,
    schedules: [{ scheduleDate: '2026-12-15', isClosed: true }],
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.deepEqual(closed, []);
});

// Booked/remaining in the walk-in day label — Ahmed 2026-12-16:
// «ضيف المحجوز والمتبقي في الحضوري». When counts are known the label
// shows «محجوز B من C، المتبقي R» against the displayed capacity;
// otherwise it stays capacity-only exactly as before.

test('label: regular day shows clinic booked/remaining against clinic capacity', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    // Service cap (10) is smaller than the clinic cap (40): the label
    // capacity is the clinic's, so the clinic booked figure is shown —
    // booked + remaining always equals the capacity in the label.
    service: { id: 'gi-first', maxDailyCapacity: 10 },
    counts: { '2026-12-15': { clinicBooked: 13, services: { 'gi-first': 4 } } },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  const today = dates.find((d) => d.dateStr === '2026-12-15');
  assert.ok(today);
  assert.equal(today.label, 'الثلاثاء (15/12) — محجوز 13 من 40، المتبقي 27');
});

test('label: schedule extra-opening day shows booked/remaining against schedule capacity', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    schedules: [{ scheduleDate: '2026-12-16', isClosed: false, maxCapacity: 10 }],
    counts: { '2026-12-16': { clinicBooked: 3, services: { 'gi-first': 3 } } },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  const extra = dates.find((d) => d.dateStr === '2026-12-16');
  assert.ok(extra);
  assert.equal(extra.label, 'الأربعاء (16/12) — تشغيل استثنائي — محجوز 3 من 10، المتبقي 7');
});

test('label: exception day shows the service booked/remaining against exception capacity', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: giFollowUp,
    // Clinic-wide booked (60) exceeds the clinic cap (40) but the
    // exception capacity (200) governs this service: its own count shows.
    counts: { '2027-02-22': { clinicBooked: 60, services: { 'gi-follow-up': 41 } } },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.equal(dates.length, 1);
  assert.equal(
    dates[0].label,
    'الإثنين (22/02) — تشغيل استثنائي — محجوز 41 من 200، المتبقي 159'
  );
});

test('label: counts missing or day missing stays capacity-only', () => {
  const noCounts = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.equal(noCounts[0].label, 'الثلاثاء (15/12) — السعة: 40 مريض');
  const nullCounts = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    counts: null,
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.equal(nullCounts[0].label, 'الثلاثاء (15/12) — السعة: 40 مريض');
  const otherDayOnly = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'gi-first', maxDailyCapacity: 40 },
    counts: { '2026-12-19': { clinicBooked: 5, services: { 'gi-first': 5 } } },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.equal(otherDayOnly[0].label, 'الثلاثاء (15/12) — السعة: 40 مريض');
  const counted = otherDayOnly.find((d) => d.dateStr === '2026-12-19');
  assert.ok(counted);
  assert.equal(counted.label, 'السبت (19/12) — محجوز 5 من 40، المتبقي 35');
});

test('label: exception day without exception capacity clamps booked, remaining 0, still listed', () => {
  // No exceptionCapacity: displayed capacity falls back to the clinic cap
  // (40) while the service already holds 45 bookings. The day stays
  // listed (exception days are not hidden by the clinic count) and the
  // label clamps so booked + remaining = capacity shown.
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: {
      id: 'gi-follow-up',
      maxDailyCapacity: 200,
      exceptionOnly: true,
      exceptions: [{ exceptionDate: '2027-02-22' }],
    },
    counts: { '2027-02-22': { clinicBooked: 45, services: { 'gi-follow-up': 45 } } },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.equal(dates.length, 1);
  assert.equal(
    dates[0].label,
    'الإثنين (22/02) — تشغيل استثنائي — محجوز 40 من 40، المتبقي 0'
  );
});

test('label: walk-in-only today shows booked/remaining with direct-attendance suffix', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: { id: 'direct', isWalkInOnly: true },
    counts: { '2026-12-15': { clinicBooked: 39, services: { direct: 2 } } },
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.equal(dates.length, 1);
  assert.equal(dates[0].label, 'الثلاثاء (15/12) — محجوز 39 من 40، المتبقي 1 — حضور مباشر');
});

test('null counts fail open: every candidate day stays visible', () => {
  const dates = buildAvailableBookingDates({
    clinic: giClinic,
    service: giFollowUp,
    counts: null,
    platformStartDate: PLATFORM_START,
    now: NOW,
  });
  assert.deepEqual(dates.map((d) => d.dateStr), ['2027-02-22']);
});
