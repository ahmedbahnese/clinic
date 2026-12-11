import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { checkRateLimit } from '@/lib/otp';
import { normalizeAndValidateEgyptianPhone } from '@/lib/rules';
import {
  decideLinkValidation,
  normalizeLinkBookingInput,
} from '@/lib/bookingPushLogic';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Link this device's push subscription to a booking so confirmation /
 * cancellation / transfer / reminder pushes reach the patient's own
 * device (Ahmed 2026-12-11). Called automatically from the receipt screen
 * when notifications were already enabled, or after the one-tap enable
 * card subscribes the device.
 *
 * Trust level matches track-with-reference: the caller must present the
 * booking reference AND the booking's phone number, and the endpoint must
 * be a real stored subscription. Every validation failure returns the
 * SAME generic Arabic error so the response never reveals whether the
 * reference or the phone was wrong. No Turnstile, consistent with the
 * subscribe endpoint; rate-limited per IP and per phone.
 */
const GENERIC_ERROR = 'تعذر ربط الإشعارات بهذا الحجز. تأكد من بيانات الحجز وحاول مرة أخرى.';

function genericFailure(status = 400) {
  return NextResponse.json(
    { error: GENERIC_ERROR },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = (request.headers.get('x-real-ip')
      || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || 'unknown').slice(0, 100);
    const ipRate = await checkRateLimit(`booking_push_link_ip_${clientIp}`, 20, 3600);
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: 'تم تجاوز عدد المحاولات المسموح بها. حاول لاحقًا.' },
        { status: 429, headers: { 'Retry-After': String(ipRate.retryAfterSeconds || 60) } }
      );
    }

    const length = Number(request.headers.get('content-length') || 0);
    if (length > 12_000) return genericFailure(413);

    const body = await request.json().catch(() => null);
    const input = normalizeLinkBookingInput(body);
    if (!input.ok) return genericFailure();

    const phoneRate = await checkRateLimit(`booking_push_link_phone_${input.phoneNumber}`, 10, 3600);
    if (!phoneRate.allowed) {
      return NextResponse.json(
        { error: 'تم تجاوز عدد المحاولات المسموح بها. حاول لاحقًا.' },
        { status: 429, headers: { 'Retry-After': String(phoneRate.retryAfterSeconds || 60) } }
      );
    }

    if (!isSupabaseAdminConfigured()) {
      return NextResponse.json(
        { error: 'تعذر الاتصال بمخزن الاشتراكات الآمن.' },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const supabase = createAdminClient();
    const [{ data: appointment }, { data: subscription }] = await Promise.all([
      supabase
        .from('appointments')
        .select('reference_number, phone_number')
        .eq('reference_number', input.referenceNumber)
        .maybeSingle(),
      supabase
        .from('web_push_subscriptions')
        .select('endpoint')
        .eq('endpoint', input.endpoint)
        .maybeSingle(),
    ]);

    const storedPhone = appointment
      ? normalizeAndValidateEgyptianPhone(appointment.phone_number || '').normalized
      : '';
    const valid = decideLinkValidation({
      appointmentFound: Boolean(appointment),
      phoneMatches: Boolean(appointment) && storedPhone === input.phoneNumber,
      endpointFound: Boolean(subscription),
    });
    if (!valid) return genericFailure();

    // Idempotent: re-linking the same device to the same booking is a no-op.
    const { error } = await supabase.from('booking_push_links').upsert(
      { reference_number: input.referenceNumber, endpoint: input.endpoint },
      { onConflict: 'reference_number,endpoint', ignoreDuplicates: true }
    );
    if (error) {
      console.error('Could not store booking push link:', error.message);
      return NextResponse.json(
        { error: 'تعذر ربط الإشعارات بالحجز الآن. حاول مرة أخرى.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Booking push link request failed:', error);
    return NextResponse.json(
      { error: 'تعذر ربط الإشعارات بالحجز الآن.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
