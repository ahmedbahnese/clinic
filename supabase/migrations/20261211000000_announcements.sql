-- Public announcements for the notifications bell (Ahmed 2026-12-11).
-- Every announcement an admin sends from the CMS is stored here first, so it
-- appears in the site bell list even when no device is subscribed to Web Push
-- yet. Announcements are public by design: the send route already rejects
-- likely identifiers (phone numbers, booking references, national IDs), so
-- this table must never contain patient data. Additive only — no existing
-- patient, staff, or content rows are changed or removed.

CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  url TEXT NOT NULL DEFAULT '/',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT announcements_title_length CHECK (char_length(title) BETWEEN 2 AND 80),
  CONSTRAINT announcements_body_length CHECK (char_length(body) BETWEEN 2 AND 240),
  CONSTRAINT announcements_image_url_length CHECK (image_url IS NULL OR char_length(image_url) <= 2048),
  CONSTRAINT announcements_url_length CHECK (char_length(url) BETWEEN 1 AND 2048)
);

CREATE INDEX IF NOT EXISTS idx_announcements_created_at
  ON public.announcements (created_at DESC);

-- Same access model as public.web_push_subscriptions: RLS on, no public
-- policies; only the service role (used by the API routes) can read/write.
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.announcements FROM anon, authenticated;
GRANT ALL ON TABLE public.announcements TO service_role;
