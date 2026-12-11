/**
 * Server glue for booking push notifications (Ahmed 2026-12-11):
 * confirmation, cancellation, transfer, and the day-before reminder.
 *
 * Every entry point is fire-and-forget and NEVER throws into its caller:
 * a push failure must never fail, roll back, or materially delay a booking
 * operation (status change, cancellation, transfer, retention cron).
 * Payloads carry clinic/service/date only (see lib/bookingPushLogic.ts).
 * Stale subscriptions (404/410 from the push service) are deleted, which
 * cascade-deletes their booking links.
 */
import webpush from 'web-push';
import { createAdminClient, isSupabaseAdminConfigured } from './supabase/admin.ts';
import {
  bookingPushKindForTransition,
  buildBookingPushPayload,
  isStalePushStatus,
  reminderLogKey,
  selectReminderCandidates,
  tomorrowCairoDateString,
  type BookingPushDetails,
  type BookingPushKind,
} from './bookingPushLogic.ts';

interface PushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

function vapidConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim());
}

function configureWebPush(): boolean {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'https://bsch-clinic.com';
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return true;
}

/**
 * Send one payload to the given subscriptions, deleting stale endpoints.
 * Returns how many devices accepted the push. Never throws.
 */
async function deliverToSubscriptions(
  subscriptions: PushSubscriptionRow[],
  payload: string,
  ttlSeconds: number
): Promise<number> {
  if (!subscriptions.length || !configureWebPush()) return 0;
  const supabase = createAdminClient();
  let sent = 0;
  const staleEndpoints: string[] = [];

  for (let offset = 0; offset < subscriptions.length; offset += 25) {
    const batch = subscriptions.slice(offset, offset + 25);
    const results = await Promise.allSettled(batch.map(async (subscription) => {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        payload,
        { TTL: ttlSeconds, urgency: 'normal' }
      );
    }));
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        sent += 1;
        return;
      }
      const statusCode = (result.reason as { statusCode?: number })?.statusCode;
      if (isStalePushStatus(statusCode)) staleEndpoints.push(batch[index].endpoint);
      console.warn('Booking push delivery failed:', statusCode || 'unknown');
    });
  }

  if (staleEndpoints.length) {
    for (let offset = 0; offset < staleEndpoints.length; offset += 100) {
      const batch = staleEndpoints.slice(offset, offset + 100);
      const { error } = await supabase.from('web_push_subscriptions').delete().in('endpoint', batch);
      if (error) console.warn('Could not delete stale push subscriptions:', error.message);
    }
  }
  return sent;
}

/** Subscriptions linked to one booking reference. Never throws. */
async function linkedSubscriptions(referenceNumber: string): Promise<PushSubscriptionRow[]> {
  const supabase = createAdminClient();
  const { data: links, error: linksError } = await supabase
    .from('booking_push_links')
    .select('endpoint')
    .eq('reference_number', referenceNumber)
    .limit(20);
  if (linksError || !links?.length) {
    if (linksError) console.warn('Could not read booking push links:', linksError.message);
    return [];
  }
  const endpoints = [...new Set(links.map((link) => link.endpoint))];
  const { data: subscriptions, error } = await supabase
    .from('web_push_subscriptions')
    .select('endpoint, p256dh, auth')
    .in('endpoint', endpoints);
  if (error) {
    console.warn('Could not read linked push subscriptions:', error.message);
    return [];
  }
  return subscriptions || [];
}

/**
 * Core send: push one booking event to every device linked to the booking.
 * Fire-and-forget; never throws.
 */
export async function sendBookingPush(
  kind: BookingPushKind,
  details: BookingPushDetails
): Promise<void> {
  try {
    if (!isSupabaseAdminConfigured() || !vapidConfigured()) return;
    const subscriptions = await linkedSubscriptions(details.referenceNumber);
    if (!subscriptions.length) return;
    const payload = JSON.stringify(buildBookingPushPayload(kind, details));
    await deliverToSubscriptions(subscriptions, payload, kind === 'reminder' ? 12 * 60 * 60 : 24 * 60 * 60);
  } catch (error) {
    console.warn('Booking push failed:', error);
  }
}

/**
 * Status-route hook: notify only on a real transition into CONFIRMED or
 * CANCELLED. Fire-and-forget; never throws.
 */
export async function notifyBookingStatusTransition(
  previousStatus: string | null | undefined,
  appointment: {
    referenceNumber: string;
    phoneNumber: string;
    clinicName: string;
    serviceName?: string | null;
    appointmentDate: string;
    status: string;
  }
): Promise<void> {
  try {
    const kind = bookingPushKindForTransition(previousStatus, appointment.status);
    if (!kind) return;
    await sendBookingPush(kind, appointment);
  } catch (error) {
    console.warn('Booking status push failed:', error);
  }
}

/**
 * Resolve booking details by reference, then send. Used where the route
 * does not already hold the appointment (cancellation approval).
 * Fire-and-forget; never throws.
 */
export async function sendBookingPushForReference(
  kind: BookingPushKind,
  referenceNumber: string
): Promise<void> {
  try {
    if (!isSupabaseAdminConfigured() || !vapidConfigured()) return;
    const supabase = createAdminClient();
    const { data: appointment, error } = await supabase
      .from('appointments')
      .select('reference_number, phone_number, clinic_name, service_name, appointment_date')
      .eq('reference_number', referenceNumber)
      .maybeSingle();
    if (error || !appointment) {
      if (error) console.warn('Could not resolve booking for push:', error.message);
      return;
    }
    await sendBookingPush(kind, {
      referenceNumber: appointment.reference_number,
      phoneNumber: appointment.phone_number,
      clinicName: appointment.clinic_name,
      serviceName: appointment.service_name,
      appointmentDate: appointment.appointment_date,
    });
  } catch (error) {
    console.warn('Booking push by reference failed:', error);
  }
}

/**
 * Cancellation-request approval hook: the review RPC returns no appointment
 * details, so resolve the reference from the request row first.
 * Fire-and-forget; never throws.
 */
export async function notifyCancellationApprovedPush(requestId: string): Promise<void> {
  try {
    if (!isSupabaseAdminConfigured() || !vapidConfigured()) return;
    const supabase = createAdminClient();
    const { data: request, error } = await (supabase as any)
      .from('cancellation_requests')
      .select('reference_number')
      .eq('id', requestId)
      .maybeSingle();
    if (error || !request?.reference_number) {
      if (error) console.warn('Could not resolve cancellation request for push:', error.message);
      return;
    }
    await sendBookingPushForReference('cancelled', request.reference_number);
  } catch (error) {
    console.warn('Cancellation approval push failed:', error);
  }
}

export interface BookingReminderSummary {
  tomorrow: string;
  candidates: number;
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * Day-before reminder run (21:00 Cairo cron): CONFIRMED bookings dated
 * tomorrow (Africa/Cairo) with a linked device get «تذكير بموعدك غدًا».
 * Insert-first into booking_reminder_log makes re-runs safe: a conflict
 * means this booking was already reminded for that date. Never throws.
 */
export async function runBookingReminders(now: Date = new Date()): Promise<BookingReminderSummary> {
  const tomorrow = tomorrowCairoDateString(now);
  const summary: BookingReminderSummary = { tomorrow, candidates: 0, sent: 0, skipped: 0, failed: 0 };
  try {
    if (!isSupabaseAdminConfigured() || !vapidConfigured()) return summary;
    const supabase = createAdminClient();

    const { data: appointments, error: appointmentsError } = await supabase
      .from('appointments')
      .select('reference_number, phone_number, clinic_name, service_name, appointment_date, status')
      .eq('appointment_date', tomorrow)
      .eq('status', 'CONFIRMED')
      .limit(1000);
    if (appointmentsError || !appointments?.length) {
      if (appointmentsError) console.warn('Reminder appointment query failed:', appointmentsError.message);
      return summary;
    }

    const references = appointments.map((a) => a.reference_number);
    const { data: links, error: linksError } = await supabase
      .from('booking_push_links')
      .select('reference_number, endpoint')
      .in('reference_number', references)
      .limit(5000);
    if (linksError || !links?.length) {
      if (linksError) console.warn('Reminder link query failed:', linksError.message);
      return summary;
    }
    const linkedReferences = new Set(links.map((link) => link.reference_number));

    const { data: logged, error: loggedError } = await supabase
      .from('booking_reminder_log')
      .select('reference_number, appointment_date')
      .eq('appointment_date', tomorrow)
      .limit(5000);
    if (loggedError) {
      // Without the dedup log we cannot prove a reminder was not already
      // sent; skip this run rather than risk double-notifying patients.
      console.warn('Reminder dedup query failed, skipping run:', loggedError.message);
      return summary;
    }
    const loggedKeys = new Set(
      (logged || []).map((row) => reminderLogKey(row.reference_number, row.appointment_date))
    );

    const targets = selectReminderCandidates(
      appointments.map((a) => ({
        referenceNumber: a.reference_number,
        appointmentDate: a.appointment_date,
        status: a.status,
        phoneNumber: a.phone_number,
        clinicName: a.clinic_name,
        serviceName: a.service_name,
      })),
      tomorrow,
      loggedKeys
    ).filter((target) => linkedReferences.has(target.referenceNumber));
    summary.candidates = targets.length;

    for (const target of targets) {
      // Insert-first dedup: conflict means another run already claimed it.
      const { error: logError } = await supabase
        .from('booking_reminder_log')
        .insert({ reference_number: target.referenceNumber, appointment_date: target.appointmentDate });
      if (logError) {
        summary.skipped += 1;
        continue;
      }
      try {
        const subscriptions = await linkedSubscriptions(target.referenceNumber);
        if (!subscriptions.length) {
          summary.skipped += 1;
          continue;
        }
        const payload = JSON.stringify(buildBookingPushPayload('reminder', target));
        const delivered = await deliverToSubscriptions(subscriptions, payload, 12 * 60 * 60);
        if (delivered > 0) summary.sent += 1;
        else summary.failed += 1;
      } catch (error) {
        summary.failed += 1;
        console.warn('Reminder push failed:', error);
      }
    }
    return summary;
  } catch (error) {
    console.warn('Booking reminder run failed:', error);
    return summary;
  }
}
