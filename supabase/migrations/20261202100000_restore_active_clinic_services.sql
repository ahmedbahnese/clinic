-- Restore the clinic service catalog without deleting existing services or appointments.
-- Existing service ids are preserved so historical appointments remain valid.
update public.clinic_services
set name = 'كشف أول مرة', updated_at = now()
where id = 'neuro_first_visit';

update public.clinic_services
set name = 'خلع', updated_at = now()
where id = 'dentistry_extraction';

insert into public.clinic_services (
  id, clinic_id, name, required_documents, instructions,
  max_daily_capacity, is_walk_in_only, is_active, display_order
)
values
  (
    'neuro_follow_up', 'neuro', 'متابعة', '{}',
    'لا توجد أوراق محددة حاليًا. الحضور في الموعد المحدد.',
    15, false, true, 2
  ),
  (
    'dentistry_filling', 'dentistry', 'حشو', array['صورة بطاقة الأب أو الأم'],
    'يرجى إحضار صورة بطاقة الأب أو الأم.',
    4, false, true, 2
  )
on conflict (id) do update set
  clinic_id = excluded.clinic_id,
  name = excluded.name,
  required_documents = excluded.required_documents,
  instructions = excluded.instructions,
  max_daily_capacity = excluded.max_daily_capacity,
  is_walk_in_only = excluded.is_walk_in_only,
  is_active = true,
  display_order = excluded.display_order,
  updated_at = now();
