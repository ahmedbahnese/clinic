/**
 * Booking availability helpers — hide fully-booked days (Ahmed 2026-12-09:
 * «نفّذ، أخفي الأيام المكتملة»).
 *
 * The booking page lists dates from getClinicBookingDateRange() filtered only
 * by working days, schedules and service exceptions — it never checked how
 * many bookings already exist per day, so a full day stayed in the dropdown
 * and the patient found out only at submit time. These helpers filter such
 * days out using the SAME capacity rules as
 * appointmentStore.getClinicAvailability() and the book_appointment_atomic
 * RPC: a day hides when the selected service is full (remaining 0) OR the
 * whole clinic is full that day.
 *
 * Hiding is display-only. The RPC still enforces both capacities at submit,
 * so a race on the last slot resolves there with the existing Arabic error.
 * A day freed by an approved cancellation (status becomes CANCELLED) counts
 * as free again immediately, because every count here excludes CANCELLED
 * appointments and the page re-fetches the counts fresh on every
 * clinic/service change (and every minute while open) — no long-lived
 * cache ever keeps a freed day hidden.
 *
 * Exception rule (Ahmed 2026-12-09): on a service exception date the
 * exception capacity is the ONLY limit for that service — the clinic
 * capacity does not hide the day for it, and its bookings do not consume
 * clinic slots (the range counts already exclude them from clinicBooked).
 * `isFullDay` therefore skips the clinic check when the date is an
 * exception date of the selected service (see `hasServiceException`).
 */

import { appointmentStore } from '../services/appointmentService.ts';

/** Booked counts for one day: clinic total + per-service totals. Counts only — never patient data. */
export interface AvailabilityDayCounts {
  clinicBooked: number;
  services: Record<string, number>;
}

/** Availability counts keyed by date (YYYY-MM-DD). Dates with no bookings are absent (= 0 booked). */
export type AvailabilityRangeCounts = Record<string, AvailabilityDayCounts>;

export interface DateCapacities {
  clinicCapacity: number;
  serviceCapacity: number;
}

/**
 * Capacities for one date, mirroring getClinicAvailability(): the clinic
 * capacity is the schedule-exception override (0 when the clinic is closed
 * that day), otherwise the clinic's daily slots; the service capacity is
 * the service-exception override, otherwise the service's daily cap,
 * otherwise the clinic's daily slots.
 */
export function getDateCapacities(input: {
  clinicMaxDailySlots: number;
  serviceMaxDailyCapacity?: number | null;
  scheduleMaxCapacity?: number | null;
  serviceExceptionCapacity?: number | null;
  isClosed?: boolean;
}): DateCapacities {
  return {
    clinicCapacity: input.isClosed ? 0 : (input.scheduleMaxCapacity ?? input.clinicMaxDailySlots),
    serviceCapacity:
      input.serviceExceptionCapacity ?? input.serviceMaxDailyCapacity ?? input.clinicMaxDailySlots,
  };
}

/**
 * Whether a date is full for the selected service: no room left in the
 * clinic as a whole, or no room left in the service itself. Walk-in-only
 * services cannot be booked online, so only the clinic capacity hides
 * their days. Missing counts mean "no data yet / fetch failed" — fail
 * open (the day stays visible) because the RPC still guards the submit.
 *
 * Exception rule (Ahmed 2026-12-09): when `isServiceExceptionDate` is
 * true the clinic check is skipped — on a service exception date the
 * exception capacity is the ONLY limit for that service.
 */
export function isFullDay(input: {
  counts?: AvailabilityDayCounts | null;
  serviceId?: string | null;
  walkInOnly?: boolean;
  clinicCapacity: number;
  serviceCapacity: number;
  isServiceExceptionDate?: boolean;
}): boolean {
  const counts = input.counts;
  if (!counts) return false;
  if (!input.isServiceExceptionDate && counts.clinicBooked >= input.clinicCapacity) return true;
  if (input.walkInOnly || !input.serviceId) return false;
  return (counts.services[input.serviceId] ?? 0) >= input.serviceCapacity;
}

export interface FilterableDate {
  dateStr: string;
  clinicCapacity: number;
  serviceCapacity: number;
  /** True when the date is an exception date of the selected service. */
  hasServiceException?: boolean;
}

/**
 * Drop fully-booked days from a candidate date list. A null counts map
 * (still loading, or the fetch failed) returns every date unchanged.
 */
export function filterFullDates<T extends FilterableDate>(
  dates: T[],
  counts: AvailabilityRangeCounts | null,
  serviceId?: string | null,
  walkInOnly?: boolean
): { visible: T[]; hiddenFullCount: number } {
  if (!counts) return { visible: dates, hiddenFullCount: 0 };
  const visible: T[] = [];
  let hiddenFullCount = 0;
  for (const date of dates) {
    if (
      isFullDay({
        counts: counts[date.dateStr],
        serviceId,
        walkInOnly,
        clinicCapacity: date.clinicCapacity,
        serviceCapacity: date.serviceCapacity,
        isServiceExceptionDate: date.hasServiceException,
      })
    ) {
      hiddenFullCount += 1;
    } else {
      visible.push(date);
    }
  }
  return { visible, hiddenFullCount };
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Validate the ?from=&to= range of the public availability-range endpoint. */
export function validateAvailabilityRange(
  from: string,
  to: string
): { valid: true } | { valid: false; error: string } {
  if (!ISO_DATE_PATTERN.test(from) || !ISO_DATE_PATTERN.test(to)) {
    return { valid: false, error: 'صيغة التاريخ غير صالحة (الصيغة المطلوبة YYYY-MM-DD)' };
  }
  const fromTime = new Date(`${from}T12:00:00Z`).getTime();
  const toTime = new Date(`${to}T12:00:00Z`).getTime();
  if (Number.isNaN(fromTime) || Number.isNaN(toTime)) {
    return { valid: false, error: 'صيغة التاريخ غير صالحة (الصيغة المطلوبة YYYY-MM-DD)' };
  }
  if (from > to) {
    return { valid: false, error: 'تاريخ البداية يجب أن يكون قبل تاريخ النهاية أو مساوياً له' };
  }
  const days = Math.round((toTime - fromTime) / 86_400_000) + 1;
  if (days > 370) {
    return { valid: false, error: 'النطاق المطلوب كبير جداً (الحد الأقصى 370 يوماً)' };
  }
  return { valid: true };
}

/**
 * The availability-range endpoint's core logic, kept framework-free so
 * `node --test` can exercise it directly (the route file itself imports
 * next/server, which plain Node cannot resolve). The route is a thin
 * wrapper around this: same validation, same counts, same no-store
 * freshness. The response carries AGGREGATE COUNTS ONLY — never patient
 * data — and CANCELLED appointments are excluded by the store query.
 */
export async function getAvailabilityRangeResponse(
  clinicId: string,
  from: string,
  to: string
): Promise<{
  status: number;
  body: Record<string, unknown>;
  cacheControl?: string;
}> {
  const rangeCheck = validateAvailabilityRange(from, to);
  if (!rangeCheck.valid) {
    return { status: 400, body: { error: rangeCheck.error } };
  }
  const result = await appointmentStore.getClinicAvailabilityRange(clinicId, from, to);
  if (!result) {
    return { status: 404, body: { error: 'العيادة المطلوبة غير موجودة' } };
  }
  return {
    status: 200,
    body: { success: true, ...result },
    cacheControl: 'no-store',
  };
}
