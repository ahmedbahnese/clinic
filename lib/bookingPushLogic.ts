/**
 * Pure logic for booking push notifications (Ahmed 2026-12-11):
 * confirmation, cancellation, transfer, and a day-before reminder sent to
 * the patient's own device.
 *
 * A push subscription is linked to a booking only from the device that made
 * the booking. Payloads carry clinic/service/date ONLY — never the patient
 * name, phone number, national ID, or queue number. The phone + reference
 * appear solely in the tap-through track URL, which is delivered to the
 * patient's own device and unlocks the same tracking view the receipt
 * already links to. Everything here is side-effect free so it can be
 * unit-tested; server glue lives in lib/bookingPush.ts, browser glue in
 * lib/pushClient.ts and components/BookingPushOptIn.tsx.
 */
import {
  formatArabicDate,
  getTodayCairoDateString,
  normalizeAndValidateEgyptianPhone,
} from './rules.ts';

export type BookingPushKind = 'confirmed' | 'cancelled' | 'transferred' | 'reminder';

export interface BookingPushDetails {
  referenceNumber: string;
  /** Used ONLY to build the tap-through track URL, never in title/body. */
  phoneNumber: string;
  clinicName: string;
  serviceName?: string | null;
  /** YYYY-MM-DD */
  appointmentDate: string;
}

export interface BookingPushPayload {
  title: string;
  body: string;
  url: string;
}

const TITLES: Record<BookingPushKind, string> = {
  confirmed: 'تم تأكيد حجزك',
  cancelled: 'تم إلغاء حجزك',
  transferred: 'تم تحويل حجزك',
  reminder: 'تذكير بموعدك غدًا',
};

/**
 * Build the push payload for a booking event. The body is clinic, service,
 * and the Arabic appointment date — no identifiers of any kind.
 */
export function buildBookingPushPayload(
  kind: BookingPushKind,
  details: BookingPushDetails
): BookingPushPayload {
  const clinic = (details.clinicName || '').trim();
  const service = (details.serviceName || '').trim();
  const date = formatArabicDate(details.appointmentDate);
  const parts = [clinic, service, date].filter(Boolean);
  const body = `${parts.join(' — ')}. اضغط لعرض تفاصيل الحجز.`;
  const url = `/appointments/track?phone=${encodeURIComponent(details.phoneNumber)}&ref=${encodeURIComponent(details.referenceNumber)}`;
  return { title: TITLES[kind], body, url };
}

/**
 * Which push (if any) a status transition earns. Only transitions INTO
 * CONFIRMED or CANCELLED notify; re-confirming an already-confirmed booking
 * (or any queue action) stays silent.
 */
export function bookingPushKindForTransition(
  previousStatus: string | null | undefined,
  nextStatus: string | null | undefined
): BookingPushKind | null {
  if (!nextStatus || previousStatus === nextStatus) return null;
  if (nextStatus === 'CONFIRMED') return 'confirmed';
  if (nextStatus === 'CANCELLED') return 'cancelled';
  return null;
}

/** Push-service responses that mean the subscription is gone for good. */
export function isStalePushStatus(statusCode: unknown): boolean {
  return statusCode === 404 || statusCode === 410;
}

/**
 * Same endpoint allowlist as the subscribe route: only real browser push
 * services may be linked to a booking.
 */
export function isSupportedPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 4096) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return host === 'fcm.googleapis.com'
      || host === 'web.push.apple.com'
      || host === 'notify.windows.com'
      || host.endsWith('.notify.windows.com')
      || host === 'push.services.mozilla.com'
      || host.endsWith('.push.services.mozilla.com');
  } catch {
    return false;
  }
}

export type LinkBookingInput =
  | { ok: true; referenceNumber: string; phoneNumber: string; endpoint: string }
  | { ok: false };

/**
 * Normalize + shape-validate a link-booking request body. Reference is
 * trimmed/uppercased and the phone normalized exactly as the track route
 * does. Any shape problem is a plain { ok: false } — the route answers
 * every failure with one generic Arabic error so callers cannot probe
 * whether the reference or the phone was wrong.
 */
export function normalizeLinkBookingInput(body: unknown): LinkBookingInput {
  if (!body || typeof body !== 'object') return { ok: false };
  const record = body as Record<string, unknown>;
  const referenceNumber = typeof record.referenceNumber === 'string'
    ? record.referenceNumber.trim().toUpperCase()
    : '';
  if (!referenceNumber || referenceNumber.length > 64) return { ok: false };

  const phoneRaw = typeof record.phoneNumber === 'string' ? record.phoneNumber : '';
  const phoneCheck = normalizeAndValidateEgyptianPhone(phoneRaw);
  if (!phoneCheck.isValid) return { ok: false };

  if (!isSupportedPushEndpoint(record.endpoint)) return { ok: false };

  return {
    ok: true,
    referenceNumber,
    phoneNumber: phoneCheck.normalized,
    endpoint: record.endpoint,
  };
}

/**
 * The link is stored only when the booking exists, the phone matches that
 * booking, and the endpoint is a real stored subscription. All three must
 * hold; the route reports any failure identically.
 */
export function decideLinkValidation(checks: {
  appointmentFound: boolean;
  phoneMatches: boolean;
  endpointFound: boolean;
}): boolean {
  return checks.appointmentFound && checks.phoneMatches && checks.endpointFound;
}

/** Tomorrow's date (YYYY-MM-DD) in Africa/Cairo, for the reminder cron. */
export function tomorrowCairoDateString(now: Date = new Date()): string {
  const today = getTodayCairoDateString(now);
  const [year, month, day] = today.split('-').map(Number);
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1, 12));
  return tomorrow.toISOString().slice(0, 10);
}

export interface ReminderCandidate {
  referenceNumber: string;
  appointmentDate: string;
  status: string;
}

/** Dedup key matching the booking_reminder_log primary key. */
export function reminderLogKey(referenceNumber: string, appointmentDate: string): string {
  return `${referenceNumber}|${appointmentDate}`;
}

/**
 * Which bookings earn tomorrow's reminder: CONFIRMED, dated tomorrow
 * (Cairo), and not already reminded for that date. Pure selection — the
 * cron route additionally insert-firsts into booking_reminder_log so a
 * re-run can never double-send even if this filter is bypassed.
 */
export function selectReminderCandidates<T extends ReminderCandidate>(
  candidates: T[],
  tomorrowDate: string,
  alreadyLoggedKeys: ReadonlySet<string>
): T[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (candidate.status !== 'CONFIRMED') return false;
    if (candidate.appointmentDate !== tomorrowDate) return false;
    const key = reminderLogKey(candidate.referenceNumber, candidate.appointmentDate);
    if (alreadyLoggedKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
