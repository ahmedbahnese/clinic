import { NextRequest, NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';
import { AuthService } from '@/services/authService';
import { notifyCancellationApprovedPush } from '@/lib/bookingPush';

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
        { error: 'غير مصرح بالبت في طلبات الإلغاء. يرجى تسجيل الدخول أولاً.' },
        { status: 401 }
      );
    }

    // Role matrix (2026-12-03): ADMIN reviews all; general RECEPTIONIST
    // (no clinic / 'general' / 'all') reviews all clinics; a receptionist
    // with a real clinicId is confined to it (enforced in the service/RPC);
    // DOCTOR reviews only their own clinic and needs a clinic assigned.
    if (staffUser.role !== 'ADMIN' && staffUser.role !== 'RECEPTIONIST' && staffUser.role !== 'DOCTOR') {
      return NextResponse.json(
        { error: 'غير مصرح لهذا الدور بمراجعة طلبات الإلغاء. المراجعة مخصصة لموظفي الاستقبال وأطباء العيادات وإدارة النظام فقط.' },
        { status: 403 }
      );
    }

    if (staffUser.role === 'DOCTOR' && (!staffUser.clinicId || staffUser.clinicId.trim() === '')) {
      return NextResponse.json(
        { error: 'غير مصرح للطبيب غير المعين على عيادة بمراجعة طلبات الإلغاء.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { decision, reason } = body;

    if (!decision || (decision !== 'APPROVED' && decision !== 'REJECTED')) {
      return NextResponse.json(
        { error: 'قرار المراجعة غير صالح. يجب اختيار إما APPROVED أو REJECTED.' },
        { status: 400 }
      );
    }

    const result = await appointmentStore.reviewCancellationRequest(
      id,
      decision,
      staffUser,
      typeof reason === 'string' ? reason.trim().slice(0, 300) : undefined,
      token
    );

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || 'تعذر البت في طلب الإلغاء' },
        { status: 400 }
      );
    }

    // Fire-and-forget booking push on approval; the helper resolves the
    // booking from the request row and never throws.
    if (decision === 'APPROVED') {
      await notifyCancellationApprovedPush(id);
    }

    return NextResponse.json({
      success: true,
      message: result.message || (decision === 'APPROVED' ? 'تمت الموافقة على طلب الإلغاء وإلغاء الحجز.' : 'تم رفض طلب الإلغاء واستمرار الحجز.'),
    });
  } catch (error) {
    console.error('Error reviewing cancellation request:', error);
    return NextResponse.json({ error: 'حدث خطأ في الخادم أثناء مراجعة طلب الإلغاء' }, { status: 500 });
  }
}

