import { NextRequest, NextResponse } from 'next/server';
import { appointmentStore } from '@/services/appointmentService';
import { checkRateLimit, checkIpRateLimit } from '@/lib/otp';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { normalizeAndValidateEgyptianPhone } from '@/lib/rules';

export async function POST(req: NextRequest) {
  try {
    // 1. IP Rate Limiting
    const forwarded = req.headers.get('x-forwarded-for');
    const clientIp = forwarded ? forwarded.split(',')[0].trim() : '127.0.0.1';
    const ipCheck = await checkIpRateLimit(clientIp);
    if (!ipCheck.allowed) {
      return NextResponse.json(
        { error: `تم تجاوز الحد المسموح من المحاولات من هذا العنوان. يرجى الانتظار ${ipCheck.retryAfterSeconds} ثانية.` },
        { status: 429 }
      );
    }

    // 2. Parse Body
    const body = await req.json().catch(() => ({}));
    const { appointmentId, referenceNumber, phoneNumber, reason, turnstileToken } = body;

    let cleanRef = referenceNumber ? String(referenceNumber).trim().toUpperCase() : '';
    const cleanAptId = appointmentId ? String(appointmentId).trim() : '';

    if (!cleanRef && !cleanAptId) {
      return NextResponse.json(
        { error: 'معرف الحجز ورقم الهاتف كلاهما مطلوب لتقديم طلب الإلغاء.' },
        { status: 400 }
      );
    }

    if (!phoneNumber) {
      return NextResponse.json(
        { error: 'رقم الهاتف مطلوب لتقديم طلب الإلغاء.' },
        { status: 400 }
      );
    }

    const phoneCheck = normalizeAndValidateEgyptianPhone(String(phoneNumber));
    if (!phoneCheck.isValid) {
      return NextResponse.json(
        { error: 'رقم الهاتف غير صالح. يرجى إدخال رقم هاتف محمول مصري صحيح مكون من 11 رقماً.' },
        { status: 400 }
      );
    }
    const cleanPhone = phoneCheck.normalized;

    // If referenceNumber is missing, resolve it from the hidden appointmentId
    if (!cleanRef && cleanAptId) {
      const apt = await appointmentStore.getAppointmentById(cleanAptId);
      if (apt) {
        cleanRef = apt.referenceNumber.toUpperCase();
      }
    }

    // 3. Phone-based Rate Limiting (Max 5 requests per 10 minutes)
    const phoneRateCheck = await checkRateLimit(`cancel_req_${cleanPhone}`, 5, 600);
    if (!phoneRateCheck.allowed) {
      return NextResponse.json(
        { error: `تم تجاوز الحد المسموح من طلبات الإلغاء لهذا الرقم. يرجى الانتظار ${phoneRateCheck.retryAfterSeconds} ثانية قبل المحاولة مجدداً.` },
        { status: 429 }
      );
    }

    // 4. Turnstile Verification — required whenever the widget is live
    // (NEXT_PUBLIC_TURNSTILE_SITE_KEY configured). Omitting the token must
    // NOT bypass verification: verifyTurnstileToken fails closed in
    // production when the token is missing or the secret is unconfigured.
    // With no site key, the cancel modal renders no widget and this block
    // is skipped (staged behaviour). Token action must be 'cancel-request'.
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
      const turnstileRes = await verifyTurnstileToken(turnstileToken, clientIp, { action: 'cancel-request' });
      if (!turnstileRes.success) {
        return NextResponse.json(
          { error: turnstileRes.error || 'فشل التحقق الأمني من الرمز، يرجى المحاولة مرة أخرى.' },
          { status: 403 }
        );
      }
    }

    // 5. Submit Cancellation Request
    const result = await appointmentStore.requestCancellation({
      appointmentId: cleanAptId || undefined,
      referenceNumber: cleanRef,
      phoneNumber: cleanPhone,
      reason: typeof reason === 'string' ? reason.trim().slice(0, 300) : undefined,
    });

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || 'تعذر تقديم طلب الإلغاء.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: result.message || 'تم إرسال طلب الإلغاء بنجاح وسيتم مراجعته بواسطة موظف الاستقبال بالمستشفى. يظل الحجز فعالاً حتى اعتماد الطلب.',
      requestId: result.requestId,
    });
  } catch (error) {
    console.error('Error submitting cancellation request:', error);
    return NextResponse.json({ error: 'حدث خطأ في الخادم أثناء تقديم طلب الإلغاء.' }, { status: 500 });
  }
}

