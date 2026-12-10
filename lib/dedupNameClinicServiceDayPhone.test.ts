import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { appointmentStore } from '../services/appointmentService.ts';
import { testAppointmentDate } from './testDates.ts';
import type { StaffUser } from '../types/index.ts';

// Duplicate rule (owner decision, 2026-12-10): block ONLY the same exact
// name + same clinic + same service + same day + same phone. Date of birth
// is NOT part of the key at all. Twins (different names) pass even with
// the same phone, clinic, service and day, and the same child in a
// different service or clinic on the same day is allowed. Names compare
// normalized, so Arabic letter variants (أ/ا, ة/ه) count as the same name.
//
// These tests run the rule through the in-memory store (the same shared
// predicate the SQL RPCs enforce); the SQL itself is checked by the
// source tests at the bottom of this file.

const adminUser: StaffUser = {
  id: 'admin-dedup-rule',
  username: 'admin',
  name: 'مدير النظام التجريبي',
  role: 'ADMIN',
  active: true,
};

const NEW_MESSAGE = /يوجد حجز بنفس الاسم ونفس الخدمة/;

test('same child, same clinic, same service, same day, same phone is blocked', async () => {
  const date = testAppointmentDate('2026-11-16'); // Monday (open)
  const first = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'عمر خالد سعيد حسن',
    phoneNumber: '01090111111',
    appointmentDate: date,
  });
  assert.equal(first.success, true, `first booking must succeed: ${first.error}`);

  const duplicate = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'عمر خالد سعيد حسن',
    phoneNumber: '01090111111',
    appointmentDate: date,
  });
  assert.equal(duplicate.success, false, 'Exact same booking must be rejected');
  assert.match(duplicate.error || '', NEW_MESSAGE);
});

test('twins: different names, same phone + DOB + clinic + service + day are allowed', async () => {
  const date = testAppointmentDate('2026-11-17'); // Tuesday (open)
  const phone = '01090222222';
  const dob = '2023-05-10';

  const twinA = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'يوسف علي محمود حسن',
    phoneNumber: phone,
    appointmentDate: date,
    dateOfBirth: dob,
  });
  assert.equal(twinA.success, true, `first twin must succeed: ${twinA.error}`);

  const twinB = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'يونس علي محمود حسن',
    phoneNumber: phone,
    appointmentDate: date,
    dateOfBirth: dob,
  });
  assert.equal(twinB.success, true, 'Second twin with a different name must be permitted');
});

test('same child in a different service of the same clinic on the same day is allowed', async () => {
  const date = testAppointmentDate('2026-11-18'); // Wednesday (open)
  const phone = '01090333333';

  const first = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    serviceId: 'dentistry_extraction',
    patientName: 'كريم سامي عبد الله',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(first.success, true, `first booking must succeed: ${first.error}`);

  const otherService = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    serviceId: 'dentistry_filling',
    patientName: 'كريم سامي عبد الله',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(otherService.success, true, 'Same child in another service must be permitted');
});

test('same child in a different clinic on the same day is allowed', async () => {
  const date = testAppointmentDate('2026-11-19'); // Thursday (open)
  const phone = '01090444444';

  const first = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'حسن محمد علي عبد الله',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(first.success, true, `first booking must succeed: ${first.error}`);

  const otherClinic = await appointmentStore.createAppointment({
    clinicId: 'echo',
    patientName: 'حسن محمد علي عبد الله',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(otherClinic.success, true, 'Same child in another clinic must be permitted');
});

test('same name with a different DOB is blocked: DOB is irrelevant to the key', async () => {
  const date = testAppointmentDate('2026-11-23'); // Monday (open)
  const phone = '01090555555';

  const first = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'مصطفى أحمد سيد علي',
    phoneNumber: phone,
    appointmentDate: date,
    dateOfBirth: '2021-02-01',
  });
  assert.equal(first.success, true, `first booking must succeed: ${first.error}`);

  const sameNameDiffDob = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'مصطفى أحمد سيد علي',
    phoneNumber: phone,
    appointmentDate: date,
    dateOfBirth: '2019-06-15',
  });
  assert.equal(sameNameDiffDob.success, false, 'Same name must be rejected even with a different DOB');
  assert.match(sameNameDiffDob.error || '', NEW_MESSAGE);
});

test('name normalization: Arabic letter variants of the same name are blocked', async () => {
  const date = testAppointmentDate('2026-11-24'); // Tuesday (open)
  const phone = '01090666666';

  const first = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'أحمد محمد علي',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(first.success, true, `first booking must succeed: ${first.error}`);

  // أ -> ا variant of the same name.
  const alefVariant = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'احمد محمد علي',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(alefVariant.success, false, 'Alef variant must be treated as the same name');
  assert.match(alefVariant.error || '', NEW_MESSAGE);

  // A genuinely different child books fine on the same phone/day.
  const other = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'فاطمة علي حسن',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(other.success, true, `different child must succeed: ${other.error}`);

  // ة -> ه variant of that child is blocked.
  const tehVariant = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'فاطمه علي حسن',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(tehVariant.success, false, 'Teh-marbuta variant must be treated as the same name');
  assert.match(tehVariant.error || '', NEW_MESSAGE);
});

test('a cancelled booking does not block re-booking the same child', async () => {
  const date = testAppointmentDate('2026-11-25'); // Wednesday (open)
  const phone = '01090777777';

  const first = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'سليم عبد الرحمن علي',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(first.success, true, `first booking must succeed: ${first.error}`);

  const cancelled = await appointmentStore.cancelAppointment(first.appointment!.id, 'اختبار إلغاء', {
    staffUser: adminUser,
  });
  assert.equal(cancelled.success, true, `cancel must succeed: ${cancelled.error}`);

  const rebooked = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    patientName: 'سليم عبد الرحمن علي',
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(rebooked.success, true, 'Re-booking after cancellation must be permitted');
});

test('transfer into a target where the same child already holds a booking is blocked; transfer elsewhere is allowed', async () => {
  const date = testAppointmentDate('2026-11-26'); // Thursday (open)
  const phone = '01090888888';
  const name = 'طارق سيد محمد حسن';

  const first = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    serviceId: 'dentistry_extraction',
    patientName: name,
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(first.success, true, `first booking must succeed: ${first.error}`);

  const secondService = await appointmentStore.createAppointment({
    clinicId: 'dentistry',
    serviceId: 'dentistry_filling',
    patientName: name,
    phoneNumber: phone,
    appointmentDate: date,
  });
  assert.equal(secondService.success, true, `second-service booking must succeed: ${secondService.error}`);

  // Transferring the first booking into the filling service on the same day
  // would duplicate the second booking — must be blocked.
  const blocked = await appointmentStore.transferClinic(
    first.appointment!.id,
    'dentistry',
    'dentistry_filling',
    'تحويل لنفس الخدمة',
    adminUser,
    undefined,
    date
  );
  assert.equal(blocked.success, false, 'Transfer into an already-held clinic+service+day must be rejected');
  assert.match(blocked.error || '', NEW_MESSAGE);

  // Transferring into a clinic where the child holds nothing is allowed.
  const allowed = await appointmentStore.transferClinic(
    first.appointment!.id,
    'echo',
    'echo_first_visit',
    'تحويل لعيادة أخرى',
    adminUser,
    undefined,
    date
  );
  assert.equal(allowed.success, true, `transfer elsewhere must succeed: ${allowed.error}`);
  assert.equal(allowed.appointment!.clinicId, 'echo');
  assert.equal(allowed.appointment!.serviceId, 'echo_first_visit');
});

test('migration: the new dedup rule is in the new SQL file', () => {
  const migrationPath = path.join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261210000000_dedup_name_clinic_service_day_phone.sql'
  );
  assert.ok(fs.existsSync(migrationPath), 'Dedup migration file must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  // Book RPC: the new key — clinic + service + phone + day + normalized name.
  assert.ok(sql.includes('a.clinic_id = p_clinic_id'), 'Book check must scope to the same clinic');
  assert.ok(sql.includes('a.service_id = p_service_id'), 'Book check must scope to the same service');
  assert.ok(
    sql.includes('public.normalize_patient_name(a.patient_name) = v_normalized_name'),
    'Book check must compare the normalized name'
  );
  assert.ok(
    sql.includes('يوجد حجز بنفس الاسم ونفس الخدمة في نفس اليوم بنفس الرقم.'),
    'Book check must return the new duplicate message'
  );

  // Transfer RPC: the same key against the TARGET clinic/service/date.
  assert.ok(sql.includes('a.clinic_id = p_target_clinic_id'), 'Transfer guard must scope to the target clinic');
  assert.ok(sql.includes('a.service_id = v_target_service.id'), 'Transfer guard must scope to the target service');
  assert.ok(
    sql.includes('لا يمكن التحويل لوجود حجز نشط آخر بنفس الاسم والخدمة واليوم والرقم.'),
    'Transfer guard must return the new duplicate message'
  );

  // The old DOB-based rule must be gone from both functions.
  assert.ok(!sql.includes('a.date_of_birth = p_date_of_birth'), 'Old book DOB check must be gone');
  assert.ok(!sql.includes('a.date_of_birth = v_apt.date_of_birth'), 'Old transfer DOB check must be gone');
  assert.ok(!sql.includes('يوجد حجز بنفس الرقم لنفس الميلاد'), 'Old duplicate message must be gone');

  // Exception-capacity logic from PR #47 must be preserved verbatim.
  assert.ok(sql.includes('v_is_service_exception_date'), 'Exception-capacity logic must be preserved');
  assert.ok(sql.includes('capacity is the ONLY limit for this service'), 'Exception-capacity rule must be preserved');
});

test('migration: the index swap replaces the legacy indexes with the new key', () => {
  const migrationPath = path.join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261210000000_dedup_name_clinic_service_day_phone.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  // New partial unique index on (clinic, service, phone, normalized name, day).
  assert.ok(
    sql.includes('idx_unique_active_apt_per_name_service_clinic_day_phone'),
    'New dedup index must be created'
  );
  const createIdx = sql.indexOf(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_apt_per_name_service_clinic_day_phone'
  );
  assert.ok(createIdx !== -1, 'New dedup index must be created by a CREATE UNIQUE INDEX statement');
  const indexBlock = sql.slice(createIdx, createIdx + 600);
  assert.ok(indexBlock.includes('service_id,'), 'New index must include service_id');
  assert.ok(
    indexBlock.includes('public.normalize_patient_name(patient_name)'),
    'New index must use the normalized patient name'
  );
  assert.ok(indexBlock.includes("WHERE (status != 'CANCELLED')"), 'New index must be partial on active bookings');

  // Safe swap: legacy indexes are dropped only after the new one is verified valid.
  assert.ok(sql.includes('indisvalid'), 'Swap must verify the new index validity via pg_index');
  const dropDOB = sql.indexOf('DROP INDEX IF EXISTS public.idx_unique_active_apt_per_phone_dob_day');
  const dropName = sql.indexOf('DROP INDEX IF EXISTS public.idx_unique_active_apt_per_phone_name_day');
  const dropClinic = sql.indexOf('DROP INDEX IF EXISTS public.idx_unique_active_apt_per_phone_patient_clinic_day');
  assert.ok(dropDOB !== -1, 'Legacy DOB index must be dropped');
  assert.ok(dropName !== -1, 'Legacy name index must be dropped');
  assert.ok(dropClinic !== -1, 'Legacy per-clinic index must be dropped');
  assert.ok(createIdx < dropDOB && createIdx < dropName && createIdx < dropClinic, 'New index must be created before the old ones are dropped');

  // The swap must not fail outright on live conflicting pairs: it raises a
  // NOTICE and keeps the old indexes instead of aborting the migration.
  assert.ok(sql.includes('RAISE NOTICE'), 'Index section must raise a notice (not fail) when live pairs still exist');
});

test('store: the new duplicate message is surfaced by the service layer', () => {
  const storePath = path.join(process.cwd(), 'services', 'appointmentService.ts');
  const store = fs.readFileSync(storePath, 'utf8');
  assert.ok(
    store.includes('يوجد حجز بنفس الاسم ونفس الخدمة في نفس اليوم بنفس الرقم.'),
    'Store must surface the new duplicate message'
  );
  assert.ok(
    store.includes('isSameChildDuplicate('),
    'Store must keep the centralized duplicate predicate'
  );
});
