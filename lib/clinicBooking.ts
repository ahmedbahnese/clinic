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
 * Clinics without a clinic-specific start date keep the existing fixed launch
 * window. Clinics with one use the regular rolling 180-day horizon, but never
 * expose a day earlier than their configured first appointment date.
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
    : platformStartDate;
  const endDate = addCalendarDays(clinicStartDate ? today : platformStartDate, horizonDays);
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
