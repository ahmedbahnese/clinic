-- Fix homepage facts: 6 real clinics (not 8), no cardiology / surgery.
--
-- Scope: CMS content ONLY (public.homepage_sections). This migration does
-- NOT touch clinics, clinic_services, appointments, or any patient data,
-- and does NOT change booking, capacities, dates, or times.
--
-- Why this is needed: the live homepage reads trust_stats / hero from the
-- homepage_sections row, which still says "٨ عيادات" and lists
-- "قلب، أعصاب، أسنان، جراحة". Fixing the code fallbacks alone would not
-- change the live page while this row overrides them.
--
-- All three updates are conditional and are no-ops if the row is already fixed.
-- The live clinics table already returns only the 6 real clinics, so it is
-- intentionally NOT touched here.

-- 1. Trust stats: "٨ عيادات" -> "٦ عيادات", with the real clinic list.
update public.homepage_sections
set content = jsonb_set(
      jsonb_set(content, '{items,0,value}', '"٦ عيادات"'::jsonb, true),
      '{items,0,desc}', '"إيكو، أسنان، جهاز هضمي، تغذية، سمعيات، نفسية وعصبية"'::jsonb, true
    ),
    updated_at = now()
where id = 'trust_stats'
  and (
    content->'items'->0->>'value' = '٨ عيادات'
    or content->'items'->0->>'desc' like '%قلب%'
  );

-- 2. Third stat: drop the surgery reference ("طب وجراحة الأطفال" -> "طب الأطفال").
update public.homepage_sections
set content = jsonb_set(
      content, '{items,2,desc}', '"كوادر مؤهلة في طب الأطفال"'::jsonb, true
    ),
    updated_at = now()
where id = 'trust_stats'
  and content->'items'->2->>'desc' like '%جراحة%';

-- 3. Hero badge: "متاح الآن لجميع عيادات الأسبوع" is misleading (audiology
-- booking does not open until 2027-02-11). Shorten to a true statement.
update public.homepage_sections
set badge_text = 'الحجز الإلكتروني متاح الآن',
    updated_at = now()
where id = 'hero'
  and badge_text = 'الحجز الإلكتروني متاح الآن لجميع عيادات الأسبوع';
