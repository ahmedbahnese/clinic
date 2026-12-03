import { NextRequest, NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';
import { AuthService } from '@/services/authService';
import { STAFF_SESSION_COOKIE } from '@/lib/staffSessionCookie';

/**
 * GET /api/clinics/[id]/availability?date=YYYY-MM-DD
 * Real availability for one clinic + date, for the transfer modal.
 *
 * Counts come from the central `appointments` table (via
 * appointmentStore.getClinicAvailability) — never from the in-memory slot
 * mock (`getAvailableSlots` / /api/slots), whose fixed capacity of 3 per
 * slot does not reflect any real clinic.
 *
 * Staff-session authenticated (Bearer token or staff cookie), like the other
 * /api/staff/* routes: the counts reveal live booking load.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader
      ? authHeader.replace('Bearer ', '').trim()
      : (req.cookies.get(STAFF_SESSION_COOKIE)?.value || '');
    const staffUser = await AuthService.verifySession(token);

    if (!staffUser) {
      return NextResponse.json(
        { error: 'غير مصرح بالوصول إلى المواعيد المتاحة. يرجى تسجيل الدخول.' },
        { status: 401 }
      );
    }

    const date = req.nextUrl.searchParams.get('date') || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T12:00:00Z`).getTime())) {
      return NextResponse.json({ error: 'تاريخ الموعد غير صالح (الصيغة المطلوبة YYYY-MM-DD)' }, { status: 400 });
    }

    // Same-clinic transfer: the appointment being transferred already
    // occupies a slot that day — exclude it so the modal does not show
    // 0 remaining for a transfer that adds no net booking.
    const excludeAppointmentId = req.nextUrl.searchParams.get('excludeAppointmentId') || undefined;

    const availability = await appointmentStore.getClinicAvailability(id, date, excludeAppointmentId);
    if (!availability) {
      return NextResponse.json({ error: 'العيادة المطلوبة غير موجودة' }, { status: 404 });
    }

    return NextResponse.json({ success: true, availability });
  } catch (error) {
    console.error('Error fetching clinic availability:', error);
    return NextResponse.json({ error: 'حدث خطأ في جلب المواعيد المتاحة' }, { status: 500 });
  }
}
