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
 * Whether a day may still be offered for online booking (Ahmed
 * 2026-12-15): a past day (Africa/Cairo) never shows — even when it was
 * not fully booked — and today hides once the clinic's working hours
 * have ended; before closing today stays visible as before.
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
