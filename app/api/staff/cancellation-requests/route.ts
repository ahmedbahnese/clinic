import { NextRequest, NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';
import { AuthService } from '@/services/authService';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.replace('Bearer ', '').trim();
    const staffUser = await AuthService.verifySession(token);

    if (!staffUser) {
      return NextResponse.json(
        { error: 'غير مصرح بالوصول إلى لوحة الموظفين. يرجى تسجيل الدخول أولاً.' },
        { status: 401 }
      );
    }

    const searchParams = req.nextUrl.searchParams;
    let clinicId = searchParams.get('clinicId') || undefined;
    const status = searchParams.get('status') || undefined;

    // Clinic confinement and role check
    // Role matrix (2026-12-03): ADMIN sees all; general RECEPTIONIST
    // (no clinic / 'general' / 'all') sees all clinics; a receptionist
    // with a real clinicId is confined to it; DOCTOR sees only their
    // own clinic and needs a clinic assigned.
    if (staffUser.role !== 'ADMIN' && staffUser.role !== 'RECEPTIONIST' && staffUser.role !== 'DOCTOR') {
      return NextResponse.json(
        { error: 'غير مصرح لهذا الدور بالاطلاع على طلبات الإلغاء.' },
        { status: 403 }
      );
    }

    if (staffUser.role === 'RECEPTIONIST') {
      if (staffUser.clinicId && staffUser.clinicId !== 'general' && staffUser.clinicId !== 'all') {
        clinicId = staffUser.clinicId;
      }
      // No clinic / 'general' / 'all' = general receptionist: no clinic
      // filter, sees requests for all clinics.
    }

    if (staffUser.role === 'DOCTOR') {
      if (!staffUser.clinicId || staffUser.clinicId.trim() === '') {
        return NextResponse.json(
          { error: 'غير مصرح للطبيب غير المعين على عيادة بالاطلاع على طلبات الإلغاء.' },
          { status: 403 }
        );
      }
      clinicId = staffUser.clinicId;
    }

    const requests = await appointmentStore.getCancellationRequests(
      { clinicId, status },
      staffUser,
      token
    );

    return NextResponse.json({
      success: true,
      user: {
        id: staffUser.id,
        name: staffUser.name,
        role: staffUser.role,
        clinicId: staffUser.clinicId,
      },
      requests,
    });
  } catch (error) {
    console.error('Error fetching cancellation requests:', error);
    return NextResponse.json({ error: 'تعذر جلب طلبات الإلغاء' }, { status: 500 });
  }
}
