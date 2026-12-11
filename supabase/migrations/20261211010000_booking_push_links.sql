-- Booking push notifications (Ahmed 2026-12-11): confirmation, cancellation,
-- transfer, and a day-before reminder, sent to the patient's own device.
--
-- A push subscription is linked to a booking only from the device that made
-- the booking (auto-linked when notifications were already enabled, or via
-- the one-tap card on the receipt screen). The link endpoint validates the
-- booking reference + phone before storing a link, so a device can only
-- receive notifications for bookings its owner can already track.
-- Payloads carry clinic/service/date only — never patient name, phone,
-- national ID, or queue number. Additive only — no existing patient, staff,
-- or content rows are changed or removed.
--
-- IMPORTANT: apply this migration BEFORE deploying the code that reads these
-- tables (link endpoint, status/cancel/review/transfer hooks, reminder
-- cron). The hooks fail soft (push errors are logged, never blocking the
-- booking operation), but links/reminders need the tables to exist.

CREATE TABLE IF NOT EXISTS public.booking_push_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number TEXT NOT NULL,
  endpoint TEXT NOT NULL REFERENCES public.web_push_subscriptions(endpoint) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT booking_push_links_reference_length CHECK (char_length(reference_number) BETWEEN 1 AND 64),
  CONSTRAINT booking_push_links_unique_pair UNIQUE (reference_number, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_booking_push_links_reference
  ON public.booking_push_links (reference_number);

-- Reminder dedup log: one row per (booking, appointment date) ever reminded.
-- Keyed by date as well as reference so a transfer to a new date earns a
-- fresh reminder for the new date, while cron re-runs can never double-send
-- for the same date (insert-first; conflict means already sent).
CREATE TABLE IF NOT EXISTS public.booking_reminder_log (
  reference_number TEXT NOT NULL,
  appointment_date DATE NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT booking_reminder_log_reference_length CHECK (char_length(reference_number) BETWEEN 1 AND 64),
  PRIMARY KEY (reference_number, appointment_date)
);

-- Same access model as public.web_push_subscriptions / public.announcements:
-- RLS on, no public policies; only the service role (used by the API routes)
-- can read/write.
ALTER TABLE public.booking_push_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.booking_push_links FROM anon, authenticated;
GRANT ALL ON TABLE public.booking_push_links TO service_role;

ALTER TABLE public.booking_reminder_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.booking_reminder_log FROM anon, authenticated;
GRANT ALL ON TABLE public.booking_reminder_log TO service_role;
