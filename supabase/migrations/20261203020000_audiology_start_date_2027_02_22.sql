-- BSCH Clinics — Audiology first bookable appointment moves to 2027-02-22.
--
-- Ahmed's decision 2026-12-03 11:07 EET: "وعدل عيادة السمعيات يكون بداية
-- حجزهم 22/2/2027" — the audiology clinic's FIRST bookable appointment date
-- changes from 2027-02-11 to 2027-02-22.
--
-- FILE ONLY — this migration is NOT applied to live Supabase. It must be run
-- in the Supabase SQL Editor after Ahmed signs in (same live-data step as
-- the other migrations). No code change is needed alongside it:
--   * the booking form date list (lib/clinicBooking.ts), the server check
--     (services/appointmentService.ts:1158) and the "first date" note in the
--     form (app/appointments/new/page.tsx:1075) all read the clinic's
--     bookingStartDate dynamically from the clinics row;
--   * the DB trigger trg_enforce_clinic_booking_start_date reads
--     clinics.booking_start_date at insert time, so it enforces 2027-02-22
--     automatically once this row changes — no trigger change needed.
--
-- Scope guardrails (Ahmed's standing decisions):
--   * BOOKING_START_DATE (2026-12-14) is NOT touched.
--   * GI follow-up (service srv_gi_1794656149464, exception day 2027-02-22)
--     is NOT touched — the shared date 2027-02-22 is a coincidence.
--   * Only the audiology row's booking_start_date changes; capacities,
--     working days, services and instructions are untouched.
--   * 2027-02-22 is a Monday, an audiology working day (Sat-Thu).

-- Move the first bookable date. The guard on the old value makes the
-- migration a no-op (0 rows) if it was already applied, so re-running it
-- is safe.
UPDATE public.clinics
SET booking_start_date = DATE '2027-02-22',
    updated_at = timezone('utc'::text, now())
WHERE id = 'audiology'
  AND booking_start_date = DATE '2027-02-11';

-- Fail loudly instead of silently leaving a wrong date: after the update
-- the live row MUST read 2027-02-22.
DO $$
DECLARE
  v_booking_start_date DATE;
BEGIN
  SELECT booking_start_date
    INTO v_booking_start_date
  FROM public.clinics
  WHERE id = 'audiology';

  IF v_booking_start_date IS DISTINCT FROM DATE '2027-02-22' THEN
    RAISE EXCEPTION 'audiology booking_start_date is %, expected 2027-02-22. Aborting: check the live clinics row before re-running.',
      v_booking_start_date;
  END IF;
END $$;

-- Verify after running (expected: one row, audiology | 2027-02-22):
-- SELECT id, booking_start_date FROM public.clinics WHERE id = 'audiology';
