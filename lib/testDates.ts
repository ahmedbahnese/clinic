import { BOOKING_START_DATE, getTodayCairoDateString } from './rules.ts';

/**
 * Test-only helper: maps a fixed fixture date to the next date with the same
 * weekday that is actually bookable right now.
 *
 * Why this exists: the appointment fixtures were written in November 2026,
 * but BOOKING_START_DATE is 2026-12-14 (an intentional launch date) and
 * createAppointment rejects anything earlier — so every fixture that books
 * an appointment on a November date fails before any business logic runs,
 * hiding real RBAC/capacity regressions behind 35 red tests.
 *
 * What is preserved from the fixture date:
 * - Same weekday (so "Monday (open)" / "Friday (closed)" comments stay true).
 * - Relative week spacing: the fixtures were deliberately spread over the
 *   two weeks starting 2026-11-15, and tests rely on that spacing — distinct
 *   dates keep per-service daily capacities separate (e.g. dentistry
 *   extraction allows 4/day) and keep calendar-exception dates distinct
 *   from ordinary booking dates. Mapping everything onto one week collapsed
 *   distinct fixtures onto the same day and created false capacity /
 *   closure failures, so the fixture's week offset is preserved too.
 * - The result is always on/after max(today in Cairo, BOOKING_START_DATE)
 *   and within the 180-day booking horizon (at most anchor + 13 days).
 *
 * This helper is for tests only. It must never be imported by app code:
 * production booking rules live in lib/rules.ts and
 * services/appointmentService.ts and are unchanged by this file.
 */
const FIXTURE_EPOCH_MS = Date.UTC(2026, 10, 15); // first fixture week: 2026-11-15
const WEEK_MS = 7 * 86400000;

export function testAppointmentDate(fixtureIsoDate: string): string {
  const ref = new Date(`${fixtureIsoDate}T00:00:00Z`);
  if (Number.isNaN(ref.getTime())) {
    throw new Error(`Invalid fixture date: ${fixtureIsoDate}`);
  }
  const weekday = ref.getUTCDay();
  const weekOffset = Math.max(
    0,
    Math.floor((ref.getTime() - FIXTURE_EPOCH_MS) / WEEK_MS)
  );
  const todayCairo = getTodayCairoDateString();
  const anchorStr = todayCairo > BOOKING_START_DATE ? todayCairo : BOOKING_START_DATE;
  const anchor = new Date(`${anchorStr}T00:00:00Z`);
  const delta = (weekday - anchor.getUTCDay() + 7) % 7;
  anchor.setUTCDate(anchor.getUTCDate() + delta + weekOffset * 7);
  return anchor.toISOString().slice(0, 10);
}

/**
 * First date with the given weekday (0=Sun..6=Sat) on/after
 * max(today in Cairo, BOOKING_START_DATE). Used when a test needs "a valid
 * near-future booking date" without a fixed fixture to anchor to (e.g. the
 * tracking invariant test, which used to book for "today" — impossible
 * before the intentional 2026-12-14 launch). Always within the 180-day
 * booking horizon (at most anchor + 6 days).
 */
export function nextBookableWeekday(weekday: number): string {
  const todayCairo = getTodayCairoDateString();
  const anchorStr = todayCairo > BOOKING_START_DATE ? todayCairo : BOOKING_START_DATE;
  const anchor = new Date(`${anchorStr}T00:00:00Z`);
  const delta = (weekday - anchor.getUTCDay() + 7) % 7;
  anchor.setUTCDate(anchor.getUTCDate() + delta);
  return anchor.toISOString().slice(0, 10);
}
