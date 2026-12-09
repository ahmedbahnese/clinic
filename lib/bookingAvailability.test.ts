import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterFullDates,
  getAvailabilityRangeResponse,
  getDateCapacities,
  isFullDay,
  validateAvailabilityRange,
  type AvailabilityRangeCounts,
  type FilterableDate,
} from './bookingAvailability.ts';
import { getTodayCairoDateString, BOOKING_START_DATE } from './rules.ts';
import { appointmentStore } from '../services/appointmentService.ts';
import type { StaffUser } from '../types/index.ts';

// Hide fully-booked days (Ahmed 2026-12-09: «نفّذ، أخفي الأيام المكتملة»).
// A day hides from the booking dropdown when the selected service is full
// that day OR the whole clinic is full; the atomic RPC still enforces both
// capacities at submit. Counts exclude CANCELLED appointments, so a day
// freed by an approved cancellation reappears.

const adminUser: StaffUser = {
  id: 'admin-test',
  username: 'admin',
  name: 'مدير النظام التجريبي',
  role: 'ADMIN',
  active: true,
};

function entry(dateStr: string, clinicCapacity = 5, serviceCapacity = 5): FilterableDate {
  return { dateStr, clinicCapacity, serviceCapacity };
}

test('getDateCapacities: clinic slots by default, overrides win', () => {
  assert.deepEqual(getDateCapacities({ clinicMaxDailySlots: 20 }), {
    clinicCapacity: 20,
    serviceCapacity: 20,
  });
  assert.deepEqual(
    getDateCapacities({ clinicMaxDailySlots: 20, serviceMaxDailyCapacity: 3 }),
    { clinicCapacity: 20, serviceCapacity: 3 }
  );
  assert.deepEqual(
    getDateCapacities({ clinicMaxDailySlots: 20, serviceMaxDailyCapacity: 3, scheduleMaxCapacity: 10 }),
    { clinicCapacity: 10, serviceCapacity: 3 }
  );
  assert.deepEqual(
    getDateCapacities({
      clinicMaxDailySlots: 20,
      serviceMaxDailyCapacity: 3,
      serviceExceptionCapacity: 200,
    }),
    { clinicCapacity: 20, serviceCapacity: 200 }
  );
  assert.deepEqual(getDateCapacities({ clinicMaxDailySlots: 20, isClosed: true }), {
    clinicCapacity: 0,
    serviceCapacity: 20,
  });
});

test('isFullDay: service full hides, clinic full hides, room shows', () => {
  const full = { clinicBooked: 5, services: { echo_first_visit: 5 } };
  assert.equal(
    isFullDay({ counts: full, serviceId: 'echo_first_visit', clinicCapacity: 5, serviceCapacity: 5 }),
    true,
    'service at capacity hides the day'
  );
  assert.equal(
    isFullDay({
      counts: { clinicBooked: 5, services: { echo_first_visit: 2 } },
      serviceId: 'echo_first_visit',
      clinicCapacity: 5,
      serviceCapacity: 5,
    }),
    true,
    'clinic at capacity hides the day even when the service has room'
  );
  assert.equal(
    isFullDay({
      counts: { clinicBooked: 3, services: { echo_first_visit: 2 } },
      serviceId: 'echo_first_visit',
      clinicCapacity: 5,
      serviceCapacity: 5,
    }),
    false,
    'room in both keeps the day'
  );
  assert.equal(
    isFullDay({ counts: null, serviceId: 'echo_first_visit', clinicCapacity: 5, serviceCapacity: 5 }),
    false,
    'no counts yet (loading / fetch failed) fails open — the day stays'
  );
  assert.equal(
    isFullDay({ counts: undefined, serviceId: 'echo_first_visit', clinicCapacity: 5, serviceCapacity: 5 }),
    false,
    'missing date in the counts map fails open'
  );
});

test('isFullDay: walk-in-only service hides on clinic fullness only', () => {
  const counts = { clinicBooked: 2, services: { audiology_ear_pressure: 99 } };
  assert.equal(
    isFullDay({
      counts,
      serviceId: 'audiology_ear_pressure',
      walkInOnly: true,
      clinicCapacity: 20,
      serviceCapacity: 20,
    }),
    false,
    'a walk-in service with a huge booked count must not hide the day on service fullness'
  );
  assert.equal(
    isFullDay({
      counts: { clinicBooked: 20, services: { audiology_ear_pressure: 0 } },
      serviceId: 'audiology_ear_pressure',
      walkInOnly: true,
      clinicCapacity: 20,
      serviceCapacity: 20,
    }),
    true,
    'a walk-in service hides the day when the clinic itself is full'
  );
});

test('filterFullDates: mixed list keeps only days with room, counts the hidden ones', () => {
  const dates = [entry('2026-12-14'), entry('2026-12-15'), entry('2026-12-16')];
  const counts: AvailabilityRangeCounts = {
    '2026-12-14': { clinicBooked: 5, services: { echo_first_visit: 5 } },
    '2026-12-15': { clinicBooked: 5, services: { echo_first_visit: 1 } },
  };
  const { visible, hiddenFullCount } = filterFullDates(dates, counts, 'echo_first_visit');
  assert.deepEqual(
    visible.map((d) => d.dateStr),
    ['2026-12-16'],
    'only the day with room in both clinic and service stays'
  );
  assert.equal(hiddenFullCount, 2, 'service-full and clinic-full days both count as hidden');
});

test('filterFullDates: null counts fail open — every date stays', () => {
  const dates = [entry('2026-12-14'), entry('2026-12-15')];
  const { visible, hiddenFullCount } = filterFullDates(dates, null, 'echo_first_visit');
  assert.deepEqual(
    visible.map((d) => d.dateStr),
    ['2026-12-14', '2026-12-15']
  );
  assert.equal(hiddenFullCount, 0);
});

test('validateAvailabilityRange: valid, malformed, reversed, too wide', () => {
  assert.deepEqual(validateAvailabilityRange('2026-12-14', '2026-12-20'), { valid: true });
  assert.equal(validateAvailabilityRange('14-12-2026', '2026-12-20').valid, false);
  assert.equal(validateAvailabilityRange('2026-12-14', '').valid, false);
  assert.equal(validateAvailabilityRange('2026-12-20', '2026-12-14').valid, false);
  assert.equal(validateAvailabilityRange('2026-12-14', '2027-12-20').valid, false, 'over 370 days');
  assert.deepEqual(validateAvailabilityRange('2026-12-14', '2027-12-18'), { valid: true }, '370 days is allowed');
});

// --- Live counts via the in-memory store (no Supabase in tests) ---------
// Echo: clinic cap 5/day, first-visit service cap 5/day. Fill one working
// day completely, prove it hides, cancel one booking (approved
// cancellation => status CANCELLED), prove the day reappears.

function nextEchoWorkingDay(): string {
  const today = getTodayCairoDateString();
  let date = today > BOOKING_START_DATE ? today : BOOKING_START_DATE;
  for (let i = 0; i < 10; i++) {
    const dayOfWeek = new Date(`${date}T12:00:00Z`).getUTCDay();
    if ([0, 1, 2, 3, 4, 6].includes(dayOfWeek)) return date;
    const next = new Date(`${date}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    date = next.toISOString().slice(0, 10);
  }
  throw new Error('no echo working day found');
}

const FULL_DAY = nextEchoWorkingDay();
const FULL_DAY_TO = (() => {
  const d = new Date(`${FULL_DAY}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
})();

const CHILDREN = [
  { name: 'يوسف أحمد محمد علي', phone: '01010000001', dob: '2021-03-15' },
  { name: 'سارة أحمد محمد علي', phone: '01010000002', dob: '2021-04-20' },
  { name: 'عمر أحمد محمد علي', phone: '01010000003', dob: '2020-11-05' },
  { name: 'مريم أحمد محمد علي', phone: '01010000004', dob: '2022-01-10' },
  { name: 'حسن أحمد محمد علي', phone: '01010000005', dob: '2021-08-25' },
];

const createdIds: string[] = [];

test('range counts: filling echo to capacity hides the day', async () => {
  for (const child of CHILDREN) {
    const result = await appointmentStore.createAppointment({
      clinicId: 'echo',
      serviceId: 'echo_first_visit',
      patientName: child.name,
      phoneNumber: child.phone,
      dateOfBirth: child.dob,
      patientAddress: 'أبو حمص - دمسنا - البحيرة',
      appointmentDate: FULL_DAY,
    });
    assert.equal(result.success, true, `booking for ${child.name} must succeed: ${result.error}`);
    assert.ok(result.appointment?.id);
    createdIds.push(result.appointment!.id);
  }

  const range = await appointmentStore.getClinicAvailabilityRange('echo', FULL_DAY, FULL_DAY_TO);
  assert.ok(range, 'range must exist for echo');
  assert.deepEqual(range!.days[FULL_DAY], {
    clinicBooked: 5,
    services: { echo_first_visit: 5 },
  });
  const nextDay = (() => {
    const d = new Date(`${FULL_DAY}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  })();
  assert.equal(
    range!.days[nextDay],
    undefined,
    'a date with no bookings inside the window stays absent from the map'
  );

  const { visible, hiddenFullCount } = filterFullDates(
    [entry(FULL_DAY, 5, 5)],
    range!.days,
    'echo_first_visit'
  );
  assert.deepEqual(visible, [], 'the full day must disappear from the dropdown');
  assert.equal(hiddenFullCount, 1);
});

test('range counts: after an approved cancellation the freed day reappears', async () => {
  // The cancellation is approved => the appointment status becomes
  // CANCELLED, so the live counts exclude it and the day has room again.
  const cancelled = await appointmentStore.cancelAppointment(createdIds[0], 'اختبار إلغاء', {
    staffUser: adminUser,
  });
  assert.equal(cancelled.success, true, `cancel must succeed: ${cancelled.error}`);

  const range = await appointmentStore.getClinicAvailabilityRange('echo', FULL_DAY, FULL_DAY_TO);
  assert.ok(range, 'range must exist for echo');
  assert.deepEqual(range!.days[FULL_DAY], {
    clinicBooked: 4,
    services: { echo_first_visit: 4 },
  });

  const { visible, hiddenFullCount } = filterFullDates(
    [entry(FULL_DAY, 5, 5)],
    range!.days,
    'echo_first_visit'
  );
  assert.deepEqual(
    visible.map((d) => d.dateStr),
    [FULL_DAY],
    'the freed day must reappear in the dropdown automatically'
  );
  assert.equal(hiddenFullCount, 0);
});

// --- Public endpoint ------------------------------------------------------
// The route is a thin wrapper around getAvailabilityRangeResponse (the
// route file imports next/server, which plain Node cannot resolve), so
// these tests exercise the endpoint's exact logic directly.

test('endpoint: valid range returns aggregate counts only, no patient data', async () => {
  const { status, body, cacheControl } = await getAvailabilityRangeResponse('echo', FULL_DAY, FULL_DAY_TO);
  assert.equal(status, 200);
  assert.equal(cacheControl, 'no-store', 'counts must never be cached');
  assert.equal(body.success, true);
  assert.equal(body.clinicId, 'echo');
  assert.equal(body.from, FULL_DAY);
  assert.equal(body.to, FULL_DAY_TO);
  const days = body.days as Record<string, { clinicBooked: number; services: Record<string, number> }>;
  assert.equal(days[FULL_DAY].clinicBooked, 4, 'one of the five echo bookings was cancelled');
  assert.equal(days[FULL_DAY].services.echo_first_visit, 4);
  const serialized = JSON.stringify(body);
  for (const leaked of ['patientName', 'phoneNumber', '01010000001', 'يوسف أحمد', 'dateOfBirth']) {
    assert.equal(serialized.includes(leaked), false, `response must not contain ${leaked}`);
  }
});

test('endpoint: unknown clinic 404, invalid range 400', async () => {
  assert.equal((await getAvailabilityRangeResponse('no-such-clinic', FULL_DAY, FULL_DAY_TO)).status, 404);
  assert.equal((await getAvailabilityRangeResponse('echo', '14-12-2026', FULL_DAY_TO)).status, 400);
  assert.equal((await getAvailabilityRangeResponse('echo', FULL_DAY_TO, FULL_DAY)).status, 400);
  assert.equal((await getAvailabilityRangeResponse('echo', '2026-12-14', '2027-12-20')).status, 400);
});
