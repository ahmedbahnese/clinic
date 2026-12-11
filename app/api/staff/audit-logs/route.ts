import { NextRequest, NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';
import { AuthService } from '@/services/authService';
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/admin';
import { mapAuditLogRow, type AuditLogRow } from '@/lib/auditLogs';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace('Bearer ', '').trim();
    const staffUser = await AuthService.verifySession(token);

    if (!staffUser || staffUser.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'غير مصرح بالوصول إلى سجل العمليات. صلاحية مدير النظام مطلوبة.' },
        { status: 403 }
      );
    }

    // The real audit trail lives in public.audit_logs (written by
    // appointmentStore.addAuditLog); read the latest 100 rows, newest first.
    // The in-memory list is only the local/mock fallback for when Supabase
    // is not configured — on the live serverless deployment it starts with
    // just the seed entries and never accumulates, which is why the tab
    // appeared empty. A DB read failure must surface as a 500, never fall
    // back to memory silently with wrong data.
    if (!isSupabaseConfigured()) {
      const logs = appointmentStore.getAuditLogs();
      return NextResponse.json({ success: true, logs });
    }

    const supabase = createAdminClient();
    const { data, error } = await (supabase as any)
      .from('audit_logs')
      .select('id, action, entity_type, entity_id, details, created_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;

    const logs = ((data ?? []) as AuditLogRow[]).map(mapAuditLogRow);
    return NextResponse.json({ success: true, logs });
  } catch (error) {
    console.error('Error fetching audit logs:', error);
    return NextResponse.json({ error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}
