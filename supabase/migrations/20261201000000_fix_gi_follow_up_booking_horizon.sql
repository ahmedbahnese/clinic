-- Gastroenterology follow-up visits must use the regular 30-day booking horizon.
-- Clear any accidental service-level exception that could expose a distant date.
UPDATE public.clinic_services
SET exception_date = NULL,
    exception_only = false,
    updated_at = timezone('utc'::text, now())
WHERE clinic_id = 'gi'
  AND (
    id = 'gi_follow_up'
    OR name ILIKE '%متابعة%'
    OR name ILIKE '%follow%up%'
  );
