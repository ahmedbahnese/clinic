import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mapAuditLogRow, type AuditLogRow } from './auditLogs.ts';

// Audit log tab fix (Ahmed 2026-12-11: «نفّذ إصلاح سجل العمليات»): the
// dashboard audit tab appeared empty because GET /api/staff/audit-logs
// returned the server process's in-memory array (two seed entries on the
// live serverless deployment), while the real trail was being written to
// the Supabase table public.audit_logs and never read back. The route now
// reads the latest 100 rows from the table and maps each row to the
// AuditLogItem shape the dashboard renders; the in-memory list remains only
// as the local/mock fallback when Supabase is not configured, and a DB read
// failure surfaces as a 500 instead of silently falling back to memory.
//
// These tests pin the row mapping (including defensive handling of the
// JSONB details payload) and, by source check, the route's read path.

const baseRow: AuditLogRow = {
  id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
  action: 'تحديث الحالة إلى CONFIRMED',
  entity_type: 'APPOINTMENT',
  entity_id: 'BSCH-1278',
  details: {
    staffName: 'أ/ منى عبد الرحيم (موظف الحجز)',
    staffRole: 'RECEPTIONIST',
    description: 'تمت مراجعة الطلب وتأكيده',
    referenceNumber: 'BSCH-1278',
  },
  created_at: '2026-12-10T17:40:00.000Z',
};

test('object details map to the dashboard shape', () => {
  assert.deepEqual(mapAuditLogRow(baseRow), {
    id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    timestamp: '2026-12-10T17:40:00.000Z',
    staffName: 'أ/ منى عبد الرحيم (موظف الحجز)',
    staffRole: 'RECEPTIONIST',
    action: 'تحديث الحالة إلى CONFIRMED',
    details: 'تمت مراجعة الطلب وتأكيده',
    referenceNumber: 'BSCH-1278',
  });
});

test('string details are used directly, with staff fallbacks', () => {
  const item = mapAuditLogRow({ ...baseRow, details: 'اعتذار من ولي الأمر' });
  assert.equal(item.details, 'اعتذار من ولي الأمر');
  assert.equal(item.staffName, '—');
  assert.equal(item.staffRole, 'STAFF');
  // No referenceNumber inside a bare-string payload: fall back to entity_id.
  assert.equal(item.referenceNumber, 'BSCH-1278');
});

test('missing details fall back cleanly', () => {
  for (const details of [null, undefined, {}, 42, ['not', 'an', 'object']]) {
    const item = mapAuditLogRow({ ...baseRow, details });
    assert.equal(item.staffName, '—', `details=${JSON.stringify(details)}`);
    assert.equal(item.staffRole, 'STAFF', `details=${JSON.stringify(details)}`);
    assert.equal(item.details, '', `details=${JSON.stringify(details)}`);
    assert.equal(item.referenceNumber, 'BSCH-1278', `details=${JSON.stringify(details)}`);
  }
});

test('referenceNumber comes from entity_id for appointment rows without one in details', () => {
  const item = mapAuditLogRow({
    ...baseRow,
    details: { staffName: 'مدير النظام', staffRole: 'ADMIN', description: 'إلغاء حجز' },
  });
  assert.equal(item.referenceNumber, 'BSCH-1278');
});

test('non-appointment rows have no referenceNumber (entity_id SYSTEM is not a booking)', () => {
  const item = mapAuditLogRow({
    ...baseRow,
    action: 'تعديل مدد الاحتفاظ',
    entity_type: 'CLINIC',
    entity_id: 'SYSTEM',
    details: {
      staffName: 'مدير النظام',
      staffRole: 'ADMIN',
      description: 'الحجوزات: 30 يوم، سجل العمليات: 14 يوم',
    },
  });
  assert.equal(item.referenceNumber, undefined);
  assert.equal(item.details, 'الحجوزات: 30 يوم، سجل العمليات: 14 يوم');
});

test('non-string detail fields are ignored instead of leaking into the UI', () => {
  const item = mapAuditLogRow({
    ...baseRow,
    details: { staffName: 123, staffRole: null, description: { nested: true }, referenceNumber: 1278 },
  });
  assert.equal(item.staffName, '—');
  assert.equal(item.staffRole, 'STAFF');
  assert.equal(item.details, '');
  // referenceNumber in details was not a string: entity_id still applies.
  assert.equal(item.referenceNumber, 'BSCH-1278');
});

// --- Route source checks: the read path must stay on the DB table. ---

const root = process.cwd();
const routeSource = fs.readFileSync(
  path.join(root, 'app/api/staff/audit-logs/route.ts'),
  'utf8',
);

test('route reads the audit_logs table, newest first, latest 100', () => {
  assert.match(routeSource, /\.from\('audit_logs'\)/);
  assert.match(routeSource, /\.order\('created_at', \{ ascending: false \}\)/);
  assert.match(routeSource, /\.limit\(100\)/);
  assert.match(routeSource, /mapAuditLogRow/);
});

test('route keeps the ADMIN-only gate exactly', () => {
  assert.match(routeSource, /staffUser\.role !== 'ADMIN'/);
  assert.match(routeSource, /غير مصرح بالوصول إلى سجل العمليات/);
  assert.match(routeSource, /\{ status: 403 \}/);
});

test('in-memory fallback is used only when Supabase is not configured', () => {
  const fallbackAt = routeSource.indexOf('appointmentStore.getAuditLogs()');
  const guardAt = routeSource.indexOf('if (!isSupabaseConfigured())');
  const dbReadAt = routeSource.indexOf(".from('audit_logs')");
  assert.ok(guardAt !== -1, 'route must guard the fallback on !isSupabaseConfigured()');
  assert.ok(fallbackAt > guardAt, 'in-memory fallback must sit inside the unconfigured guard');
  assert.ok(dbReadAt > fallbackAt, 'DB read must be the configured path, not an afterthought');
  // Exactly one in-memory read: no silent memory fallback on DB error.
  assert.equal(routeSource.split('appointmentStore.getAuditLogs()').length - 1, 1);
});

test('DB read error surfaces as the existing Arabic 500, never masked', () => {
  assert.match(routeSource, /if \(error\) throw error;/);
  assert.match(routeSource, /حدث خطأ في الخادم/);
  assert.match(routeSource, /\{ status: 500 \}/);
});
