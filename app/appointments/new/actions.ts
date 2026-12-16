'use server';

import { headers } from 'next/headers';
import { appointmentStore } from '@/services/appointmentService';
import { normalizeAndValidateEgyptianPhone, validatePatientName, validateGuardianNationalId, validateDateOfBirth, getTodayCairoDateString } from '@/lib/rules';
import { isClinicDayBookable, SAME_DAY_PUBLIC_BOOKING_ERROR } from '@/lib/clinicBooking';
import { checkIpRateLimit } from '@/lib/otp';
import { verifyTurnstileToken } from '@/lib/turnstile';
import type { Appointment } from '@/types';

export interface BookingFormData {
  clinicId: string;
  serviceId?: string;
  serviceName?: string;
  patientName: string;
  phoneNumber: string;
  patientAge?: string;
  dateOfBirth?: string;
  patientAddress: string;
  nationalId?: string;
  serviceType?: string;
  appointmentDate: string;
  appointmentTime?: string;
  notes?: string;
  turnstileToken?: string;
}

export async function submitBooking(data: BookingFormData): Promise<{
  success: boolean;
  appointment?: Appointment;
  error?: string;
}> {
  try {
    // 0. IP Rate Limiting (Persistent on Supabase, in-memory in dev fallback)
    const headerList = await headers();
    const forwardedFor = headerList.get('x-forwarded-for');
    const clientIp = forwardedFor ? forwardedFor.split(',')[0].trim() : (headerList.get('x-real-ip') || '127.0.0.1');
    const ipCheck = await checkIpRateLimit(clientIp);
    if (!ipCheck.allowed) {
      return {
        success: false,
        error: `تم تجاوز الحد الأقصى لعدد المحاولات المسموح به من هذا العنوان. يرجى الانتظار لمدة ${ipCheck.retryAfterSeconds || 60} ثانية قبل المحاولة مجدداً.`,
      };
    }

    // 1. Strict Business Logic Check: Walk-in Only services are rejected server-side
    // (0b) Turnstile bot protection — active whenever the widget is live.
    // The gate is the SITE key (not both keys): once
    // NEXT_PUBLIC_TURNSTILE_SITE_KEY is configured, the widget renders and
    // a token is expected. verifyTurnstileToken then fails closed in
    // production if TURNSTILE_SECRET_KEY is missing, so a site-key-only
    // state can never silently skip verification (see lib/turnstile.ts).
    // With NO site key configured, the widget renders nothing, no token is
    // sent, and this block is skipped — booking keeps working exactly as
    // today (staged behaviour). The token must carry action 'booking'.
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
      const turnstileRes = await verifyTurnstileToken(data.turnstileToken, clientIp, { action: 'booking' });
      if (!turnstileRes.success) {
        return {
          success: false,
          error: turnstileRes.error || 'فشل التحقق الأمني لمكافحة الروبوتات. يرجى إعادة المحاولة.',
        };
      }
    }

    if (data.serviceType === 'WALK_IN_PROCEDURE' || data.serviceType === 'EMERGENCY') {
      return {
        success: false,
        error:
          'هذه الخدمة لا تقبل الحجز الإلكتروني المسبق. يلزم الحضور المباشر للمستشفى، ويتم تسجيل الحالة في نفس اليوم عبر موظف الاستقبال بناءً على التقييم الطبي.',
      };
    }

    // 2. Validate patient name & length
    const nameCheck = validatePatientName(data.patientName);
    if (!nameCheck.isValid) {
      return {
        success: false,
        error: nameCheck.error || 'يرجى إدخال الاسم الرباعي بشكل صحيح',
      };
    }
    if (data.patientName.trim().length > 150) {
      return {
        success: false,
        error: 'اسم المريض طويل جداً (الحد الأقصى 150 حرفاً)',
      };
    }

    // 3. Validate patient address length
    if (data.patientAddress && data.patientAddress.trim().length > 250) {
      return {
        success: false,
        error: 'عنوان المريض طويل جداً (الحد الأقصى 250 حرفاً)',
      };
    }

    // 4. Validate notes length
    if (data.notes && data.notes.trim().length > 500) {
      return {
        success: false,
        error: 'الملاحظات الإضافية طويلة جداً (الحد الأقصى 500 حرفاً)',
      };
    }

    // 5. Validate Egyptian phone number
    const phoneCheck = normalizeAndValidateEgyptianPhone(data.phoneNumber);
    if (!phoneCheck.isValid) {
      return {
        success: false,
        error: phoneCheck.error || 'يرجى إدخال رقم هاتف محمول مصري صحيح مكون من 11 رقماً',
      };
    }

    // 6. Validate Guardian National ID if provided (optional 14 digits)
    if (data.nationalId && data.nationalId.trim().length > 0) {
      const nidCheck = validateGuardianNationalId(data.nationalId);
      if (!nidCheck.isValid) {
        return {
          success: false,
          error: nidCheck.error || 'الرقم القومي لولي الأمر غير صحيح، يجب أن يتكون من 14 رقماً',
        };
      }
    }

    // 7. Validate Date & Booking Horizon
    if (!data.appointmentDate) {
      return {
        success: false,
        error: 'يرجى اختيار تاريخ الموعد المناسب',
      };
    }

    // 8. Server validation of clinic operating days & calendar exceptions (Precedence Rule)
    const clinic = (await appointmentStore.getClinicByIdAsync(data.clinicId)) || appointmentStore.getClinicById(data.clinicId);
    if (!clinic || !clinic.isActive) {
      return {
        success: false,
        error: 'العيادة المختارة غير متاحة للحجز حالياً',
      };
    }

    // 8b. Same-day booking is staff walk-in only (Ahmed 2026-12-16):
    // the public online booking never accepts today's date
    // (Africa/Cairo) for any clinic or service, exception days
    // included. The dropdown no longer offers today; this is the
    // server safety net for a stale page or a hand-crafted request.
    // Staff walk-in (POST /api/appointments/walk-in) is a separate
    // authenticated path and still books same-day as before.
    if (data.appointmentDate === getTodayCairoDateString()) {
      return {
        success: false,
        error: SAME_DAY_PUBLIC_BOOKING_ERROR,
      };
    }

    // 8c. A past day can never be booked, even when it was not fully
    // booked (Ahmed 2026-12-15). The atomic RPC also rejects past
    // dates (Africa/Cairo).
    if (!isClinicDayBookable(data.appointmentDate, clinic.workingHours)) {
      return {
        success: false,
        error: 'هذا اليوم انتهى ولا يمكن الحجز فيه. يرجى اختيار يوم قادم من القائمة.',
      };
    }

    // 9. A real, active service belonging to the selected clinic is mandatory.
    if (!data.serviceId || !data.serviceId.trim()) {
      return {
        success: false,
        error: 'يرجى اختيار الخدمة المطلوبة من خدمات العيادة قبل تأكيد الحجز',
      };
    }
    let clinicServices;
    try {
      clinicServices = await appointmentStore.getClinicServices(data.clinicId);
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'تعذر الاتصال بقاعدة البيانات لجلب خدمات العيادة. يرجى المحاولة لاحقاً.',
      };
    }
    const matched = clinicServices.find((s) => s.id === data.serviceId && s.isActive);
    if (!matched) {
      return {
        success: false,
        error: 'الخدمة المختارة غير متاحة في هذه العيادة أو تم إيقافها',
      };
    }
    const isServiceExceptionDate = matched.exceptionDate === data.appointmentDate;
    // Advance booking is capped at one year for bookable services. The old
    // 30-day cap was removed (2026-12-03); service exception dates may still
    // be booked beyond the cap. Walk-in-only services are rejected later in
    // createAppointment (staff same-day workflow), so no 30-day branch
    // remains here.
    const maxHorizonDate = new Date();
    maxHorizonDate.setUTCDate(maxHorizonDate.getUTCDate() + 365);
    const maxHorizonString = maxHorizonDate.toISOString().split('T')[0];
    if (data.appointmentDate > maxHorizonString && !isServiceExceptionDate) {
      return {
        success: false,
        error: 'الحجز المسبق متاح لمدة عام للخدمات القابلة للحجز.',
      };
    }

    const scheduleOverride = await appointmentStore.getClinicScheduleForDate(data.clinicId, data.appointmentDate);
    if (scheduleOverride) {
      if (scheduleOverride.isClosed && !isServiceExceptionDate) {
        return {
          success: false,
          error: `العيادة مغلقة في هذا التاريخ${scheduleOverride.closureReason ? ': ' + scheduleOverride.closureReason : ' نظراً لعطلة رسمية أو ظرف طارئ.'}، يرجى اختيار تاريخ آخر.`,
        };
      }
    } else if (!isServiceExceptionDate) {
      const appointmentDateObj = new Date(data.appointmentDate + 'T12:00:00Z');
      const dayOfWeek = appointmentDateObj.getUTCDay();
      if (!clinic.daysOfWeek.includes(dayOfWeek)) {
        return {
          success: false,
          error: 'العيادة المختارة لا تعمل في هذا اليوم (عطلة أسبوعية). يرجى اختيار يوم عمل رسمي للعيادة.',
        };
      }
    }

    // 9b. Date of birth is mandatory and is the authoritative source of the age.
    const dobCheck = validateDateOfBirth(data.dateOfBirth, data.appointmentDate);
    if (!dobCheck.isValid) {
      return {
        success: false,
        error: dobCheck.error || 'يرجى اختيار تاريخ ميلاد الطفل من التقويم',
      };
    }

    // 10. Create appointment in store / database
    const result = await appointmentStore.createAppointment({
      clinicId: data.clinicId,
      serviceId: data.serviceId,
      serviceName: matched.name,
      patientName: data.patientName.trim(),
      phoneNumber: phoneCheck.normalized,
      patientAge: dobCheck.age?.formatted || data.patientAge?.trim(),
      dateOfBirth: data.dateOfBirth?.trim(),
      patientAddress: data.patientAddress?.trim(),
      guardianNationalId: data.nationalId?.trim(),
      appointmentDate: data.appointmentDate,
      appointmentTime: data.appointmentTime || '09:00',
      notes: data.notes?.trim(),
    });

    if (!result.success || !result.appointment) {
      return {
        success: false,
        error: result.error || 'تعذر تسجيل طلب الحجز، يرجى المحاولة لاحقاً',
      };
    }

    return {
      success: true,
      appointment: result.appointment,
    };
  } catch (err: any) {
    console.error('Error in submitBooking server action:', err);
    return {
      success: false,
      error: 'حدث خطأ في معالجة طلب الحجز، يرجى إعادة المحاولة',
    };
  }
}
