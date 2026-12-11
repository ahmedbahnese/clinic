/**
 * Audit log (سجل العمليات) — row mapping for the staff dashboard tab.
 *
 * The audit trail is written to the Supabase table public.audit_logs by
 * appointmentStore.addAuditLog (services/appointmentService.ts), but until
 * now nothing read it back: GET /api/staff/audit-logs returned the server
 * process's in-memory array, which on the live serverless deployment starts
 * with only the two seed entries and never accumulates — so the dashboard
 * tab appeared empty even though the table held the real trail (263 rows
 * verified live 2026-12-10). Ahmed approved the fix 2026-12-11
 * («نفّذ إصلاح سجل العمليات»): the route now reads the latest 100 rows from
 * the table (newest first, the same order the in-memory list used) and maps
 * each row to the AuditLogItem shape the dashboard renders. The in-memory
 * list remains only as the local/mock fallback when Supabase is not
 * configured; a DB read failure surfaces as a 500 instead of silently
 * falling back to memory with wrong data.
 *
 * Row shape (supabase/migrations/20261024000000_init_bsch_clinics.sql):
 * id, user_id, action, entity_type, entity_id, details JSONB, ip_address,
 * created_at. The insert writes details as
 * { staffName, staffRole, description, referenceNumber } with entity_type
 * 'APPOINTMENT' + entity_id = booking reference for booking actions, or
 * 'CLINIC' + entity_id 'SYSTEM' otherwise. The mapping below is defensive
 * about the JSONB payload (object, bare string, missing, or malformed)
 * because the table is the long-lived record and older rows must still
 * render.
 */

import type { AuditLogItem } from '../types/index.ts';

/** One row of public.audit_logs as selected by the audit-logs route. */
export interface AuditLogRow {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: unknown;
  created_at: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** Map one public.audit_logs row to the dashboard's AuditLogItem shape. */
export function mapAuditLogRow(row: AuditLogRow): AuditLogItem {
  const detailsRecord = asRecord(row.details);
  const referenceNumber =
    asNonEmptyString(detailsRecord?.referenceNumber) ??
    (row.entity_type === 'APPOINTMENT' ? asNonEmptyString(row.entity_id) : undefined);

  return {
    id: row.id,
    timestamp: row.created_at,
    staffName: asNonEmptyString(detailsRecord?.staffName) ?? '—',
    staffRole: asNonEmptyString(detailsRecord?.staffRole) ?? 'STAFF',
    action: row.action,
    details:
      typeof row.details === 'string'
        ? row.details
        : (asNonEmptyString(detailsRecord?.description) ?? ''),
    ...(referenceNumber ? { referenceNumber } : {}),
  };
}
