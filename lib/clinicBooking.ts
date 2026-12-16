const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function latestDate(...dates: string[]): string {
  return dates.reduce((latest, value) => (value > latest ? value : latest));
}

/**
 * Returns the date range shown by the booking form.
 * The window NEVER exposes a past day (Ahmed 2026-12-15: «اليوم اللي عدى
 * حتى لو مش مكتمل الحجز يختفي»): it starts at the latest of today
 * (Africa/Cairo, supplied by the caller), the platform launch date and the
 * clinic's own first appointment date, and rolls 180 days from the later
 * of today / launch. Before launch this reproduces the old fixed window
 * exactly; after launch yesterday simply falls out of the list even when
 * it was not fully booked.
 * (The old 30-day cap was removed 2026-12-03; the window is now 180 days
 * for every bookable service, matching the six-months note in the form.)
 */
export function getClinicBookingDateRange(
  today: string,
  platformStartDate: string,
  clinicStartDate?: string,
  horizonDays = 180
): string[] {
  if (!ISO_DATE_PATTERN.test(today) || !ISO_DATE_PATTERN.test(platformStartDate)) return [];
  if (clinicStartDate && !ISO_DATE_PATTERN.test(clinicStartDate)) return [];

  const startDate = clinicStartDate
    ? latestDate(today, platformStartDate, clinicStartDate)
    : latestDate(today, platformStartDate);
  const endDate = addCalendarDays(
    clinicStartDate ? today : latestDate(today, platformStartDate),
    horizonDays
  );
  if (startDate > endDate) return [];

  const dates: string[] = [];
  for (let date = startDate; date <= endDate; date = addCalendarDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

export function getLatestClinicBookingDate(today: string, horizonDays = 180): string {
  if (!ISO_DATE_PATTERN.test(today)) return '';
  return addCalendarDays(today, horizonDays);
}

export function isBeforeClinicBookingStartDate(appointmentDate: string, clinicStartDate?: string): boolean {
  return Boolean(
    clinicStartDate &&
    ISO_DATE_PATTERN.test(appointmentDate) &&
    ISO_DATE_PATTERN.test(clinicStartDate) &&
    appointmentDate < clinicStartDate
  );
}

/** Current date (YYYY-MM-DD) and minutes-since-midnight in Africa/Cairo. */
export function getCairoNowParts(now: Date = new Date()): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

/**
 * Closing minute-of-day from a clinic working-hours string ('08:30-14:00').
 * Falls back to 14:00 — the verified closing time of every clinic — when
 * the stored value cannot be parsed, so today still hides after hours
 * instead of staying bookable all evening.
 */
export function getClinicClosingMinutes(workingHours?: string | null): number {
  const match = /(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/.exec(workingHours ?? '');
  if (!match) return 14 * 60;
  const closes = Number(match[3]) * 60 + Number(match[4]);
  return closes > 0 && closes <= 24 * 60 ? closes : 14 * 60;
}

/**
 * Whether a day may still be offered for booking (Ahmed 2026-12-15): a
 * past day (Africa/Cairo) never shows — even when it was not fully
 * booked — and today hides once the clinic's working hours have ended;
 * before closing today stays visible. Since 2026-12-16 this predicate
 * serves the STAFF walk-in list (same-day attendance during hours) and
 * the public action's past-day safety net; the public online list uses
 * the stricter isPublicOnlineBookingDate below.
 */
export function isClinicDayBookable(
  dateStr: string,
  workingHours?: string | null,
  now: Date = new Date()
): boolean {
  if (!ISO_DATE_PATTERN.test(dateStr)) return false;
  const cairo = getCairoNowParts(now);
  if (dateStr < cairo.date) return false;
  if (dateStr > cairo.date) return true;
  return cairo.minutes < getClinicClosingMinutes(workingHours);
}

/**
 * Same-day booking is staff walk-in only (Ahmed 2026-12-16: «الحجز في
 * نفس اليوم لأي عيادة يظهر في الحجز الحضوري فقط من بوابة الموظفين ولا
 * يظهر في الحجز العام»): the public online booking never offers or
 * accepts today's date (Africa/Cairo) for any clinic or service —
 * including a service exception day falling today. The earliest public
 * date is tomorrow; same-day registration happens in person at
 * reception through the staff portal, which keeps using
 * isClinicDayBookable/buildAvailableBookingDates unchanged.
 */
export function isPublicOnlineBookingDate(
  dateStr: string,
  now: Date = new Date()
): boolean {
  if (!ISO_DATE_PATTERN.test(dateStr)) return false;
  return dateStr > getCairoNowParts(now).date;
}

/** Public rejection for a same-day online booking attempt. */
export const SAME_DAY_PUBLIC_BOOKING_ERROR =
  'الحجز الإلكتروني يبدأ من الغد. لحجز اليوم توجّه للعيادة ويتم التسجيل حضوريًا من موظف الاستقبال.';

/** Bookable services accept advance bookings for up to one year. */
export function isExtendedBookingService(
  clinicId?: string,
  serviceId?: string,
  isWalkInOnly = false
): boolean {
  return Boolean(clinicId && serviceId && !isWalkInOnly);
}

export function formatClinicBookingStartDate(date?: string): string {
  if (!date || !ISO_DATE_PATTERN.test(date)) return '';
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

/**
 * Split preparation/instruction text into one line per item, so the booking
 * page always shows the items stacked vertically (one under the other).
 * Newlines are the normal separator. A flat text whose numbered items lost
 * their line breaks (e.g. after a CMS edit) is split on the numbered markers
 * as a fallback. Only a digit followed by "." or ")" plus a space starts a
 * new item, so times ("8:30"), ages ("3 شهور", "5 سنوات") and percentages
 * ("10%") never split.
 */
export function splitInstructionLines(text: string): string[] {
  if (!text) return [];
  const lines = text
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length !== 1) return lines;
  // Single flat line: split before each numbered marker ("1. ", "2) ", ...).
  const parts = lines[0]
    .split(/(?=\d+[.)]\s)/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : lines;
}

/** Keep the source order and numbering while hiding only the first age rule. */
export function getClinicInstructionLines(instructions: string, hideFirstAgeRule = false): string[] {
  return splitInstructionLines(instructions).filter(
    (line) => !(hideFirstAgeRule && /^1[.)]\s*/.test(line))
  );
}

/**
 * Available-date list for the staff walk-in (quick reception) booking —
 * Ahmed 2026-12-15: «خلي الحجز الحضوري يظهر الأيام المتاحة زي قواعد
 * الحجز العادي ويخفي اللي اكتمل واللي عدي». The walk-in form used a
 * free calendar input plus a blind weekly-working-days check that ignored
 * exceptions, so an exception day falling on a weekly day off (e.g. GI
 * follow-up Mon 2027-02-22, clinic works Tue/Sat) was rejected in the UI
 * before ever reaching the server.
 *
 * This mirrors the public booking form's candidate rules exactly: clinic
 * working days + schedule exceptions (extra opening days with their own
 * capacity, closures hidden) + service exception days; an exceptionOnly
 * service shows only its exception day(s); a walk-in-only (direct
 * attendance) service shows today only. Past days never show, today hides
 * once clinic hours end (same-day attendance during hours stays), and a
 * fully-booked day hides when live counts are supplied — on a service
 * exception date the exception capacity is the ONLY limit (Ahmed
 * 2026-12-09), so the clinic count never hides that day for the service.
 * Counts are aggregate-only; null counts fail open (day stays visible)
 * because the atomic RPC still enforces capacity at submit.
 */
export interface AvailableBookingDate {
  dateStr: string;
  label: string;
  maxCapacity: number;
  clinicCapacity: number;
  serviceCapacity: number;
  hasServiceException: boolean;
  isException: boolean;
}

export interface AvailableDatesClinic {
  daysOfWeek?: number[] | null;
  maxDailySlots: number;
  workingHours?: string | null;
  bookingStartDate?: string;
}

export interface AvailableDatesService {
  id: string;
  maxDailyCapacity?: number | null;
  exceptionDate?: string;
  exceptionCapacity?: number;
  exceptionOnly?: boolean;
  isWalkInOnly?: boolean;
  exceptions?: { exceptionDate: string; exceptionCapacity?: number }[];
}

export interface AvailableDatesSchedule {
  scheduleDate: string;
  isClosed: boolean;
  maxCapacity?: number | null;
}

export type AvailableDatesCounts = Record<
  string,
  { clinicBooked: number; services: Record<string, number> }
>;

const ARABIC_DAY_NAMES = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function buildAvailableBookingDates(input: {
  clinic: AvailableDatesClinic;
  service?: AvailableDatesService | null;
  schedules?: AvailableDatesSchedule[];
  counts?: AvailableDatesCounts | null;
  platformStartDate: string;
  now?: Date;
  horizonDays?: number;
}): AvailableBookingDate[] {
  const { clinic, service, platformStartDate } = input;
  const schedules = input.schedules ?? [];
  const now = input.now ?? new Date();
  const today = getCairoNowParts(now).date;
  const earliestAllowedDate = clinic.bookingStartDate || platformStartDate;
  const allowedDays =
    clinic.daysOfWeek && clinic.daysOfWeek.length > 0 ? clinic.daysOfWeek : [0, 1, 2, 3, 4, 6];

  const serviceExceptions = service?.exceptions?.length
    ? service.exceptions
    : service?.exceptionDate
      ? [{ exceptionDate: service.exceptionDate, exceptionCapacity: service.exceptionCapacity }]
      : [];
  const serviceExceptionOnly = Boolean(service?.exceptionOnly && serviceExceptions.length > 0);

  // Ahmed 2026-12-16: «ضيف المحجوز والمتبقي في الحضوري» — when live
  // counts for the day are known, the walk-in day label shows booked and
  // remaining against the SAME capacity the label displays (transfer
  // dialog wording: «المتبقي X من Y (محجوز Z)»). The booked figure is
  // the one governed by that capacity: on a service-exception day the
  // exception capacity limits that service only, so the service's own
  // booked count is shown; on a regular/schedule day the displayed
  // capacity is the clinic's, so clinicBooked is shown even when the
  // selected service has a smaller cap of its own (that cap still hides
  // the day when full, below). Booked is clamped into [0, capacity] so
  // booked + remaining always equals the capacity shown and remaining
  // never goes negative (e.g. an exception day without a set exception
  // capacity can hold more service bookings than the clinic cap).
  // Counts unknown (null/loading/missing day) → capacity-only label,
  // exactly as before (fail-open).
  const labelFor = (
    dateStr: string,
    maxCapacity: number,
    isException: boolean,
    suffix = '',
    bookedCount?: number
  ) => {
    const dayOfWeek = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
    const [, mm, dd] = dateStr.split('-');
    const head = `${ARABIC_DAY_NAMES[dayOfWeek]} (${dd}/${mm})${isException ? ' — تشغيل استثنائي' : ''}`;
    if (bookedCount === undefined) {
      return `${head} — السعة: ${maxCapacity} مريض${suffix}`;
    }
    const booked = Math.min(Math.max(bookedCount, 0), maxCapacity);
    const remaining = maxCapacity - booked;
    return `${head} — محجوز ${booked} من ${maxCapacity}، المتبقي ${remaining}${suffix}`;
  };

  const buildEntry = (
    dateStr: string,
    schedule: AvailableDatesSchedule | undefined,
    serviceException: { exceptionDate: string; exceptionCapacity?: number } | undefined,
    suffix = ''
  ): AvailableBookingDate => {
    const maxCapacity =
      serviceException?.exceptionCapacity ?? schedule?.maxCapacity ?? clinic.maxDailySlots;
    const dayCounts = input.counts?.[dateStr];
    const bookedCount = !dayCounts
      ? undefined
      : serviceException && service?.id
        ? (dayCounts.services[service.id] ?? 0)
        : dayCounts.clinicBooked;
    return {
      dateStr,
      label: labelFor(dateStr, maxCapacity, Boolean(schedule || serviceException), suffix, bookedCount),
      maxCapacity,
      clinicCapacity: schedule?.isClosed ? 0 : (schedule?.maxCapacity ?? clinic.maxDailySlots),
      serviceCapacity:
        serviceException?.exceptionCapacity ?? service?.maxDailyCapacity ?? clinic.maxDailySlots,
      hasServiceException: Boolean(serviceException),
      isException: Boolean(schedule || serviceException),
    };
  };

  const isOpenOn = (dateStr: string): boolean => {
    const schedule = schedules.find((s) => s.scheduleDate === dateStr);
    if (schedule) return !schedule.isClosed;
    return allowedDays.includes(new Date(`${dateStr}T12:00:00Z`).getUTCDay());
  };

  const candidates: AvailableBookingDate[] = [];

  if (service?.isWalkInOnly) {
    // Direct-attendance service: today only, during clinic hours, and only
    // when the clinic is actually open today (working day, an extra-opening
    // schedule exception, or a service exception today).
    const schedule = schedules.find((s) => s.scheduleDate === today);
    const serviceException = serviceExceptions.find((e) => e.exceptionDate === today);
    if (
      isClinicDayBookable(today, clinic.workingHours, now) &&
      (isOpenOn(today) || serviceException) &&
      !schedule?.isClosed
    ) {
      candidates.push(buildEntry(today, schedule, serviceException, ' — حضور مباشر'));
    }
  } else if (serviceExceptionOnly) {
    for (const serviceException of serviceExceptions) {
      const dateStr = serviceException.exceptionDate;
      if (dateStr < earliestAllowedDate) continue;
      if (!isClinicDayBookable(dateStr, clinic.workingHours, now)) continue;
      const schedule = schedules.find((s) => s.scheduleDate === dateStr);
      if (schedule?.isClosed) continue;
      candidates.push(buildEntry(dateStr, schedule, serviceException));
    }
  } else {
    const rangeDates = getClinicBookingDateRange(
      today,
      platformStartDate,
      clinic.bookingStartDate,
      input.horizonDays ?? 180
    );
    for (const dateStr of rangeDates) {
      if (!isClinicDayBookable(dateStr, clinic.workingHours, now)) continue;
      const schedule = schedules.find((s) => s.scheduleDate === dateStr);
      const serviceException = serviceExceptions.find((e) => e.exceptionDate === dateStr);
      if (schedule?.isClosed) continue;
      if (isOpenOn(dateStr) || serviceException) {
        candidates.push(buildEntry(dateStr, schedule, serviceException));
      }
    }
    // Append a distant service exception day so it stays visible even
    // outside the normal window (same as the public booking form).
    for (const serviceException of serviceExceptions) {
      const dateStr = serviceException.exceptionDate;
      if (dateStr < earliestAllowedDate) continue;
      if (!isClinicDayBookable(dateStr, clinic.workingHours, now)) continue;
      if (candidates.some((d) => d.dateStr === dateStr)) continue;
      const schedule = schedules.find((s) => s.scheduleDate === dateStr);
      if (schedule?.isClosed) continue;
      candidates.push(buildEntry(dateStr, schedule, serviceException));
    }
  }

  candidates.sort((a, b) => (a.dateStr < b.dateStr ? -1 : a.dateStr > b.dateStr ? 1 : 0));

  // Hide fully-booked days when live counts are known (fail-open on null).
  const counts = input.counts;
  if (!counts) return candidates;
  return candidates.filter((date) => {
    const day = counts[date.dateStr];
    if (!day) return true;
    if (!date.hasServiceException && day.clinicBooked >= date.clinicCapacity) return false;
    if (service?.isWalkInOnly || !service?.id) return true;
    return (day.services[service.id] ?? 0) < date.serviceCapacity;
  });
}
