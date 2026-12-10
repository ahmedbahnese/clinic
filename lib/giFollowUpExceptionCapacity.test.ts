import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { appointmentStore } from '../services/appointmentService.ts';
import {
  filterFullDates,
  isFullDay,
  type AvailabilityRangeCounts,
} from './bookingAvailability.ts';
import type { StaffUser } from '../types/index.ts';

// GI follow-up exception capacity is independent of the clinic count
// (Ahmed 2026-12-09: «اليوم الاستثناء غير مرتبط بعدد العيادة»):
// on a service exception date the exception capacity is the ONLY limit
// for that service, and its bookings do not consume clinic slots.
// GI follow-up «متابعة المترددين» (srv_gi_1794656149464), exceptionOnly
// on 2027-02-22 with capacity 200; GI clinic slots are 40/day. So the
// exception day must accept 200 follow-up bookings, and the clinic cap
// must still hold for every normal service/date.

const adminUser: StaffUser = {
  id: 'admin-gi-capacity',
  username: 'admin',
  name: 'مدير النظام التجريبي',
  role: 'ADMIN',
  active: true,
};

const EXCEPTION_DATE = '2027-02-22';
const FOLLOW_UP = 'srv_gi_1794656149464';
const FIRST_VISIT_DAY = '2026-12-15'; // Tuesday, a GI working day.

// One distinct child per booking index: the duplicate rule is per
// (name + clinic + service + day + phone), so a distinct phone keeps
// every booking allowed. DOBs start 2015-01-01 (+1 day per index) so
// every child is 3–12 years old at the visit date and the DOB is always
// before the visit.
function child(i: number): { name: string; phone: string; dob: string } {
  const phone = `010${String(20000000 + i)}`; // 01020000000 + i, 11 digits.
  const dobDate = new Date('2015-01-01T12:00:00Z');
  dobDate.setUTCDate(dobDate.getUTCDate() + i);
  return { name: 'يوسف أحمد محمد علي', phone, dob: dobDate.toISOString().slice(0, 10) };
}

async function bookFollowUp(i: number) {
  const c = child(i);
  return appointmentStore.createAppointment({
    clinicId: 'gi',
    serviceId: FOLLOW_UP,
    patientName: c.name,
    phoneNumber: c.phone,
    dateOfBirth: c.dob,
    patientAddress: 'أبو حمص - دمسنا - البحيرة',
    appointmentDate: EXCEPTION_DATE,
  });
}

function nextEchoWorkingDay(): string {
  const base = new Date('2026-12-09T12:00:00Z');
  base.setUTCDate(base.getUTCDate() + 14);
  for (let i = 0; i < 10; i++) {
    const dateStr = base.toISOString().slice(0, 10);
    if ([0, 1, 2, 3, 4, 6].includes(base.getUTCDay())) return dateStr;
    base.setUTCDate(base.getUTCDate() + 1);
  }
  throw new Error('no echo working day found');
}

const ECHO_DAY = nextEchoWorkingDay();
const followUpIds: string[] = [];

test('clinic cap still enforced for normal services (two services share the clinic cap)', async () => {
  // Echo: clinic 5/day, each service 5/day. 3 first-visit + 2 follow-up
  // fill the CLINIC while both services still have room — the 6th booking
  // (first-visit) must fail on the clinic cap, not the service cap.
  for (let i = 0; i < 3; i++) {
    const c = child(1000 + i);
    const res = await appointmentStore.createAppointment({
      clinicId: 'echo',
      serviceId: 'echo_first_visit',
      patientName: c.name,
      phoneNumber: c.phone,
      dateOfBirth: c.dob,
      patientAddress: 'أبو حمص - دمسنا - البحيرة',
      appointmentDate: ECHO_DAY,
    });
    assert.equal(res.success, true, `echo first-visit ${i} must succeed: ${res.error}`);
  }
  for (let i = 0; i < 2; i++) {
    const c = child(1010 + i);
    const res = await appointmentStore.createAppointment({
      clinicId: 'echo',
      serviceId: 'echo_follow_up',
      patientName: c.name,
      phoneNumber: c.phone,
      dateOfBirth: c.dob,
      patientAddress: 'أبو حمص - دمسنا - البحيرة',
      appointmentDate: ECHO_DAY,
    });
    assert.equal(res.success, true, `echo follow-up ${i} must succeed: ${res.error}`);
  }
  const sixth = child(1020);
  const blocked = await appointmentStore.createAppointment({
    clinicId: 'echo',
    serviceId: 'echo_first_visit',
    patientName: sixth.name,
    phoneNumber: sixth.phone,
    dateOfBirth: sixth.dob,
    patientAddress: 'أبو حمص - دمسنا - البحيرة',
    appointmentDate: ECHO_DAY,
  });
  assert.equal(blocked.success, false, '6th echo booking must fail: the clinic cap is 5');
  assert.match(blocked.error || '', /عيادة/, 'the rejection must be the clinic-capacity error (not the service-capacity error)');

  const avail = await appointmentStore.getClinicAvailability('echo', ECHO_DAY);
  assert.ok(avail);
  assert.equal(avail!.clinicBooked, 5, 'clinic counts all 5 normal bookings');
  assert.equal(avail!.clinicRemaining, 0);
});

test('exception service books past the clinic cap: the 41st follow-up succeeds', async () => {
  // GI clinic cap is 40 — under the old rule the 41st follow-up would be
  // rejected. Under the new rule the exception capacity (200) is the only
  // limit, so all 41 succeed.
  for (let i = 0; i < 41; i++) {
    const res = await bookFollowUp(i);
    assert.equal(res.success, true, `follow-up ${i + 1} must succeed: ${res.error}`);
    assert.ok(res.appointment?.id);
    followUpIds.push(res.appointment!.id);
  }

  const avail = await appointmentStore.getClinicAvailability('gi', EXCEPTION_DATE);
  assert.ok(avail);
  assert.equal(avail!.clinicBooked, 0, 'exception bookings do not consume clinic slots');
  assert.equal(avail!.clinicRemaining, 40, 'the clinic still shows all 40 slots free');
  const followUpRow = avail!.services.find((s) => s.id === FOLLOW_UP)!;
  assert.equal(followUpRow.capacity, 200);
  assert.equal(followUpRow.booked, 41);
  assert.equal(followUpRow.remaining, 159);
  assert.equal(followUpRow.hasExceptionOnDate, true);
  const firstVisitRow = avail!.services.find((s) => s.id === 'gi_first_visit')!;
  assert.equal(firstVisitRow.booked, 0);

  const range = await appointmentStore.getClinicAvailabilityRange('gi', EXCEPTION_DATE, EXCEPTION_DATE);
  assert.ok(range);
  assert.deepEqual(range!.days[EXCEPTION_DATE], {
    clinicBooked: 0,
    services: { [FOLLOW_UP]: 41 },
  });

  // The exception day must NOT hide for the exception service while it
  // has room — even though 41 > the clinic cap of 40.
  const { visible, hiddenFullCount } = filterFullDates(
    [{ dateStr: EXCEPTION_DATE, clinicCapacity: 40, serviceCapacity: 200, hasServiceException: true }],
    range!.days,
    FOLLOW_UP
  );
  assert.deepEqual(visible.map((d) => d.dateStr), [EXCEPTION_DATE]);
  assert.equal(hiddenFullCount, 0);

  // Counterfactual: if the clinic were full of NORMAL bookings, the
  // exception day still shows for the exception service — but hides for
  // any other service (the flag is what makes the difference).
  const fullClinicCounts = { clinicBooked: 40, services: { [FOLLOW_UP]: 41 } };
  assert.equal(
    isFullDay({
      counts: fullClinicCounts,
      serviceId: FOLLOW_UP,
      clinicCapacity: 40,
      serviceCapacity: 200,
      isServiceExceptionDate: true,
    }),
    false,
    'a full clinic must not hide the exception day for the exception service'
  );
  assert.equal(
    isFullDay({
      counts: fullClinicCounts,
      serviceId: FOLLOW_UP,
      clinicCapacity: 40,
      serviceCapacity: 200,
    }),
    true,
    'without the exception flag the same counts hide the day (old behaviour)'
  );
});

test('transfer into the exception service past the clinic cap succeeds', async () => {
  // A GI first-visit booking on a normal working day, transferred into the
  // follow-up on the exception day while 41 follow-ups already exist
  // (past the clinic cap of 40). Under the old rule the transfer RPC /
  // modal would reject it on the clinic cap; under the new rule the
  // exception capacity (200) is the only limit.
  const c = child(2000);
  const created = await appointmentStore.createAppointment({
    clinicId: 'gi',
    serviceId: 'gi_first_visit',
    patientName: c.name,
    phoneNumber: c.phone,
    dateOfBirth: c.dob,
    patientAddress: 'أبو حمص - دمسنا - البحيرة',
    appointmentDate: FIRST_VISIT_DAY,
  });
  assert.equal(created.success, true, `source booking must succeed: ${created.error}`);

  const transferred = await appointmentStore.transferClinic(
    created.appointment!.id,
    'gi',
    FOLLOW_UP,
    'تحويل للمتابعة في يوم الاستثناء',
    adminUser,
    undefined,
    EXCEPTION_DATE
  );
  assert.equal(transferred.success, true, `transfer into the exception service must succeed: ${transferred.error}`);
  assert.equal(transferred.appointment!.serviceId, FOLLOW_UP);
  assert.equal(transferred.appointment!.appointmentDate, EXCEPTION_DATE);

  const avail = await appointmentStore.getClinicAvailability('gi', EXCEPTION_DATE);
  assert.equal(
    avail!.services.find((s) => s.id === FOLLOW_UP)!.booked,
    42,
    'the transferred booking counts toward the exception service'
  );
});

test('exception service fills to 200; the 201st fails on the service cap', async () => {
  // 42 already booked (41 creates + 1 transfer) — 158 more reach 200.
  for (let i = 41; i < 199; i++) {
    const res = await bookFollowUp(i);
    assert.equal(res.success, true, `follow-up ${i + 1} must succeed: ${res.error}`);
    followUpIds.push(res.appointment!.id);
  }
  const over = await bookFollowUp(199);
  assert.equal(over.success, false, 'the 201st follow-up must fail: the exception capacity is 200');
  assert.match(over.error || '', /متابعة المترددين/, 'the rejection names the follow-up service');
  assert.match(over.error || '', /200/, 'the rejection quotes the 200 capacity');

  const avail = await appointmentStore.getClinicAvailability('gi', EXCEPTION_DATE);
  const followUpRow = avail!.services.find((s) => s.id === FOLLOW_UP)!;
  assert.equal(followUpRow.booked, 200);
  assert.equal(followUpRow.remaining, 0);
  assert.equal(avail!.clinicBooked, 0, 'even 200 exception bookings consume no clinic slots');

  const range = await appointmentStore.getClinicAvailabilityRange('gi', EXCEPTION_DATE, EXCEPTION_DATE);
  const { visible, hiddenFullCount } = filterFullDates(
    [{ dateStr: EXCEPTION_DATE, clinicCapacity: 40, serviceCapacity: 200, hasServiceException: true }],
    range!.days,
    FOLLOW_UP
  );
  assert.deepEqual(visible, [], 'the day hides once the SERVICE itself is full at 200');
  assert.equal(hiddenFullCount, 1);
});

test('cancellation frees the exception slot and the day reappears', async () => {
  const cancelled = await appointmentStore.cancelAppointment(followUpIds[0], 'اختبار إلغاء', {
    staffUser: adminUser,
  });
  assert.equal(cancelled.success, true, `cancel must succeed: ${cancelled.error}`);

  const avail = await appointmentStore.getClinicAvailability('gi', EXCEPTION_DATE);
  const followUpRow = avail!.services.find((s) => s.id === FOLLOW_UP)!;
  assert.equal(followUpRow.booked, 199);
  assert.equal(followUpRow.remaining, 1);

  const range = await appointmentStore.getClinicAvailabilityRange('gi', EXCEPTION_DATE, EXCEPTION_DATE);
  assert.deepEqual(range!.days[EXCEPTION_DATE], {
    clinicBooked: 0,
    services: { [FOLLOW_UP]: 199 },
  });
  const { visible, hiddenFullCount } = filterFullDates(
    [{ dateStr: EXCEPTION_DATE, clinicCapacity: 40, serviceCapacity: 200, hasServiceException: true }],
    range!.days,
    FOLLOW_UP
  );
  assert.deepEqual(visible.map((d) => d.dateStr), [EXCEPTION_DATE], 'the freed day must reappear');
  assert.equal(hiddenFullCount, 0);

  // The freed slot is bookable again.
  const rebooked = await bookFollowUp(3000);
  assert.equal(rebooked.success, true, `rebooking the freed slot must succeed: ${rebooked.error}`);
});

test('migration: exception-capacity rule is in the new SQL', () => {
  const migrationPath = path.join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261209000000_gi_follow_up_exception_capacity.sql'
  );
  assert.ok(fs.existsSync(migrationPath), 'the new migration file must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.ok(
    sql.includes('CREATE OR REPLACE FUNCTION public.book_appointment_atomic('),
    'migration must redefine book_appointment_atomic'
  );
  assert.ok(
    sql.includes('CREATE OR REPLACE FUNCTION public.transfer_appointment_clinic_atomic('),
    'migration must redefine transfer_appointment_clinic_atomic'
  );
  assert.ok(
    sql.includes('IF NOT v_is_service_exception_date THEN'),
    'both RPCs must skip the clinic-cap check on a service exception date'
  );
  assert.ok(
    sql.includes('FROM public.clinic_service_exceptions e'),
    'the clinic counts must exclude exception-service bookings'
  );
  assert.ok(
    sql.includes('v_effective_service_capacity'),
    'the book RPC must resolve the exception capacity for the service check'
  );
  assert.ok(
    !sql.includes('DROP FUNCTION IF EXISTS public.transfer_appointment_clinic_atomic(TEXT, TEXT, TEXT, UUID, TEXT)'),
    'the 5-param transfer overload must NOT be dropped'
  );
  assert.ok(
    sql.includes('GRANT EXECUTE ON FUNCTION public.book_appointment_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, UUID, DATE) TO service_role;'),
    'the book RPC grant must be preserved'
  );
});

test('booking page + transfer modal wire the exception flag (source)', () => {
  const page = fs.readFileSync(
    path.join(process.cwd(), 'app', 'appointments', 'new', 'page.tsx'),
    'utf8'
  );
  assert.ok(
    page.includes('hasServiceException: true'),
    'exception-only dates must carry hasServiceException'
  );
  assert.ok(
    page.includes('hasServiceException: Boolean(serviceException)'),
    'regular-loop dates must carry the per-date exception flag'
  );

  const dashboard = fs.readFileSync(
    path.join(process.cwd(), 'app', 'staff', '(protected)', 'dashboard', 'page.tsx'),
    'utf8'
  );
  const flagUses = (dashboard.match(/hasExceptionOnDate/g) || []).length;
  assert.ok(flagUses >= 4, `transfer modal must use hasExceptionOnDate (found ${flagUses})`);
  assert.ok(
    dashboard.includes('clinicRemaining <= 0 && !targetServiceHasException'),
    'the transfer confirm must skip the clinic gate for the exception service'
  );
});
