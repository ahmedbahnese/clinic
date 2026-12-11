import { NextRequest, NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';
import { AuthService } from '@/services/authService';
import { notifyBookingStatusTransition } from '@/lib/bookingPush';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const { reason } = body;

    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace('Bearer ', '').trim();
    const staffUser = token ? await AuthService.verifySession(token) : null;

    if (!staffUser) {
      return NextResponse.json(
        { error: 'غير مصرح بإلغاء الحجز مباشرة. إلغاء الحجز متاح للموظفين المخولين فقط أو عبر تقديم طلب إلغاء للمراجعة.' },
        { status: 401 }
      );
    }

    // Snapshot before cancelling so the booking push can carry the
    // clinic/date and only fire on a real transition into CANCELLED.
    const before = await appointmentStore.getAppointmentByIdAsync(id, token);

    const result = await appointmentStore.cancelAppointment(id, reason, {
      staffUser,
      userToken: token,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error || 'تعذر إلغاء الحجز' }, { status: 400 });
    }

    // Fire-and-forget booking push; the helper never throws.
    if (before) {
      await notifyBookingStatusTransition(before.status, { ...before, status: 'CANCELLED' });
    }

    return NextResponse.json({
      success: true,
      message: 'تم إلغاء الحجز بنجاح',
    });
  } catch (error) {
    console.error('Error cancelling appointment:', error);
    return NextResponse.json({ error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}

