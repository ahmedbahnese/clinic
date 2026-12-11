import { NextRequest, NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';
import { AuthService } from '@/services/authService';
import { sendBookingPush } from '@/lib/bookingPush';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace('Bearer ', '').trim();
    const staffUser = await AuthService.verifySession(token);

    if (!staffUser) {
      return NextResponse.json(
        { error: 'غير مصرح لك بتحويل المريض. يرجى تسجيل الدخول.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { targetClinicId, targetServiceId, reason, targetAppointmentDate } = body;

    if (!targetClinicId) {
      return NextResponse.json({ error: 'العيادة المحول إليها مطلوبة' }, { status: 400 });
    }

    if (!targetServiceId || typeof targetServiceId !== 'string' || !targetServiceId.trim()) {
      return NextResponse.json({ error: 'يجب اختيار خدمة تابعة للعيادة المحول إليها قبل إتمام التحويل' }, { status: 400 });
    }

    // Optional target date (YYYY-MM-DD). Absent/empty = original appointment
    // date (backward compatible). A malformed value is rejected here, before
    // it reaches the store — the store re-validates as well.
    let normalizedTargetDate: string | undefined;
    if (targetAppointmentDate !== undefined && targetAppointmentDate !== null && String(targetAppointmentDate).trim() !== '') {
      const value = String(targetAppointmentDate).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(`${value}T12:00:00Z`).getTime())) {
        return NextResponse.json({ error: 'تاريخ الموعد الجديد غير صالح' }, { status: 400 });
      }
      normalizedTargetDate = value;
    }

    const result = await appointmentStore.transferClinic(id, targetClinicId, targetServiceId, reason, staffUser, token, normalizedTargetDate);
    if (!result.success || !result.appointment) {
      return NextResponse.json({ error: result.error || 'تعذر تحويل المريض' }, { status: 400 });
    }

    // Fire-and-forget booking push with the NEW clinic/service/date; the
    // helper never throws, so a push failure cannot affect the transfer.
    await sendBookingPush('transferred', result.appointment);

    return NextResponse.json({
      success: true,
      message: `تم تحويل المريض إلى ${result.appointment.clinicName} — خدمة ${result.appointment.serviceName || ''} برقم دور جديد #${result.appointment.queueNumber} بتاريخ ${result.appointment.appointmentDate}`,
      appointment: result.appointment,
    });
  } catch (error) {
    console.error('Error in transfer API:', error);
    return NextResponse.json({ error: 'حدث خطأ في الخادم' }, { status: 500 });
  }
}
