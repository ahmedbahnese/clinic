-- ------------------------------------------------------------------------
-- Transfer with an explicit target date (2026-12-03, Track 1)
-- ------------------------------------------------------------------------
-- FILE ONLY — apply manually in the Supabase SQL Editor; there is no
-- automatic migration runner in this project.
--
-- Adds a 6-parameter overload of transfer_appointment_clinic_atomic with
-- p_target_appointment_date DATE DEFAULT NULL (NULL = the original
-- appointment date, for backward compatibility). The existing 5-parameter
-- overload is deliberately NOT dropped: old callers keep working.
--
-- Differences from the 5-param version (20261113000000):
--   * every check and update that used v_apt.appointment_date now uses
--     v_target_date (advisory locks, schedule check, clinic/service
--     capacity counts, queue number, duplicate guard, and the UPDATE,
--     which now also sets appointment_date = v_target_date);
--   * past-date rejection (a transfer may never land on a past day);
--   * 365-day advance horizon, same as new bookings — a configured service
--     exception date is an explicit override and may lie beyond it;
--   * exceptionOnly services (e.g. GI follow-up, 2027-02-22 only) are
--     transferable only onto one of their exception dates — this closes
--     the hole where a transfer could land a follow-up on an ordinary day;
--   * target-clinic booking_start_date is enforced here too (the service
--     layer already checks it; the trigger trg_enforce_clinic_booking_start_date
--     is the final guard). Walk-in-only services are exempt, as before;
--   * the transfer note records old date -> new date.
--
-- Same-clinic transfer (2026-12-03 addendum): the old "target must differ
-- from source" rejection is gone. A transfer inside the SAME clinic is
-- allowed when the service and/or the day actually changes; only a true
-- no-op (same clinic + same service + same date) is rejected
-- ('لا يوجد تغيير — اختر خدمة أو يومًا مختلفًا'). The clinic capacity
-- count excludes the appointment itself, since a same-clinic same-day
-- transfer adds no net booking. Nothing else changes: no DROP, no data
-- rewrite, the UPDATE still touches only the one appointment being
-- transferred (see the safety note in the Track 1 report, §0).
--
-- service.start_date: NO clinic_services.start_date column exists in any
-- repo migration as of 2026-12-03 (verified by search), and the booking
-- RPC does not check one either — so this function does NOT reference it.
-- If such a column is ever added, enforce it in services/appointmentService.ts
-- (ClinicService.startDate, already wired) and add the check here.
-- ------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.transfer_appointment_clinic_atomic(
  p_appointment_id TEXT,
  p_target_clinic_id TEXT,
  p_target_service_id TEXT,
  p_staff_user_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_target_appointment_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID;
  v_staff_record RECORD;
  v_apt RECORD;
  v_target_clinic RECORD;
  v_target_service RECORD;
  v_target_schedule RECORD;
  v_effective_capacity INTEGER;
  v_effective_service_capacity INTEGER;
  v_current_target_booked INTEGER;
  v_current_service_booked INTEGER;
  v_new_queue_number INTEGER;
  v_dow INTEGER;
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_today_cairo DATE := (timezone('Africa/Cairo', now()))::DATE;
  v_target_date DATE;
  v_is_service_exception_date BOOLEAN := false;
  v_transfer_note TEXT;
  v_rows_updated INTEGER := 0;
BEGIN
  -- 1. Determine caller identity
  IF auth.uid() IS NOT NULL THEN
    v_caller_id := auth.uid();
    IF p_staff_user_id IS NOT NULL AND p_staff_user_id != auth.uid() THEN
      RETURN jsonb_build_object('success', false, 'error', 'غير مصرح: لا يمكن انتحال هوية موظف مختلفة.');
    END IF;
  ELSIF p_staff_user_id IS NOT NULL THEN
    v_caller_id := p_staff_user_id;
  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'غير مصرح: يلزم توفير جلسة موظف موثقة للتحويل.');
  END IF;

  SELECT id, full_name, role, clinic_id, is_active
  INTO v_staff_record
  FROM public.staff_profiles
  WHERE id = v_caller_id;

  IF NOT FOUND OR v_staff_record.is_active != true THEN
    RETURN jsonb_build_object('success', false, 'error', 'حساب الموظف غير صالح أو غير نشط.');
  END IF;

  -- 2. Lock appointment row
  SELECT * INTO v_apt
  FROM public.appointments
  WHERE (id::text = p_appointment_id OR reference_number = p_appointment_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'الموعد المطلوب تحويله غير موجود.');
  END IF;

  IF v_apt.status IN ('COMPLETED', 'CANCELLED') THEN
    RETURN jsonb_build_object('success', false, 'error', 'لا يمكن تحويل حجز مكتمل أو ملغي مسبقاً.');
  END IF;

  IF v_staff_record.role = 'DOCTOR' AND v_staff_record.clinic_id IS NOT NULL AND v_staff_record.clinic_id != v_apt.clinic_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'غير مصرح للطبيب بتحويل مريض مسجل في عيادة أخرى.');
  END IF;

  IF v_staff_record.role = 'RECEPTIONIST' AND v_staff_record.clinic_id IS NOT NULL AND v_staff_record.clinic_id != v_apt.clinic_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'غير مصرح لموظف الاستقبال بتحويل مريض مسجل في عيادة أخرى.');
  END IF;

  -- Target date: explicit choice, otherwise the original appointment date.
  -- Computed before the no-op check below, which needs it.
  v_target_date := COALESCE(p_target_appointment_date, v_apt.appointment_date);

  -- Same-clinic transfer: allowed when the service and/or the day actually
  -- changes. Only a true no-op (same clinic + same service + same date)
  -- is rejected — it would churn the record (new queue number, history
  -- row) without changing anything.
  IF v_apt.clinic_id = p_target_clinic_id
     AND v_apt.service_id = p_target_service_id
     AND v_apt.appointment_date = v_target_date THEN
    RETURN jsonb_build_object('success', false, 'error', 'لا يوجد تغيير — اختر خدمة أو يومًا مختلفًا.');
  END IF;

  IF v_target_date < v_today_cairo THEN
    RETURN jsonb_build_object('success', false, 'error', 'لا يمكن تحويل الموعد إلى تاريخ ماضي.');
  END IF;

  -- 3. Lock target clinic+date, then patient+date (same order as booking RPC)
  PERFORM pg_advisory_xact_lock(hashtext('booking_' || p_target_clinic_id || '_' || v_target_date::text));
  PERFORM pg_advisory_xact_lock(hashtext('patient_day_' || v_apt.phone_number || '_' || v_target_date::text));

  -- Is the target date one of the target service's explicit exception dates?
  -- Computed up front because the weekday check below exempts it (same as
  -- book_appointment_atomic). clinic_service_exceptions may not exist in
  -- older deployments; the legacy clinic_services.exception_date column is
  -- the fallback. A nonexistent service simply yields false here; the
  -- mandatory-service check in 4b rejects it.
  IF to_regclass('public.clinic_service_exceptions') IS NOT NULL THEN
    v_is_service_exception_date := EXISTS (
      SELECT 1 FROM public.clinic_service_exceptions
      WHERE service_id = p_target_service_id AND exception_date = v_target_date
    );
  END IF;
  IF NOT v_is_service_exception_date THEN
    SELECT EXISTS (
      SELECT 1 FROM public.clinic_services cs
      WHERE cs.id = p_target_service_id
        AND cs.clinic_id = p_target_clinic_id
        AND cs.is_active = true
        AND cs.exception_date = v_target_date
    ) INTO v_is_service_exception_date;
  END IF;

  -- 4. Validate target clinic
  SELECT * INTO v_target_clinic
  FROM public.clinics
  WHERE id = p_target_clinic_id;

  IF NOT FOUND OR NOT v_target_clinic.is_active THEN
    RETURN jsonb_build_object('success', false, 'error', 'العيادة المحول إليها غير موجودة أو غير مفعلة.');
  END IF;

  SELECT * INTO v_target_schedule
  FROM public.clinic_schedules
  WHERE clinic_id = p_target_clinic_id AND schedule_date = v_target_date;

  IF FOUND THEN
    IF v_target_schedule.is_closed THEN
      RETURN jsonb_build_object('success', false, 'error', 'العيادة المحول إليها مغلقة في هذا اليوم نظراً لظرف طارئ أو عطلة رسمية.');
    END IF;
    v_effective_capacity := COALESCE(v_target_schedule.max_capacity, v_target_clinic.max_daily_slots);
  ELSE
    v_dow := EXTRACT(DOW FROM v_target_date)::INTEGER;
    -- A service exception date is an explicit override of the weekly
    -- schedule (e.g. GI follow-up 2027-02-22 is a Monday; GI works Tue/Sat).
    IF NOT (v_dow = ANY(v_target_clinic.days_of_week)) AND NOT v_is_service_exception_date THEN
      RETURN jsonb_build_object('success', false, 'error', 'العيادة المحول إليها لا تعمل في هذا اليوم (عطلة أسبوعية).');
    END IF;
    v_effective_capacity := v_target_clinic.max_daily_slots;
  END IF;

  SELECT COUNT(*) INTO v_current_target_booked
  FROM public.appointments
  WHERE clinic_id = p_target_clinic_id
    AND appointment_date = v_target_date
    AND status != 'CANCELLED'
    -- The appointment itself already occupies a slot that day: a
    -- same-clinic same-day transfer adds no net booking, so it must not
    -- count toward the target-day load. (No-op for cross-clinic transfers,
    -- where the appointment lives in another clinic.)
    AND id != v_apt.id;

  IF v_current_target_booked >= v_effective_capacity THEN
    RETURN jsonb_build_object('success', false, 'error', format('سعة العيادة المحول إليها مكتملة في هذا اليوم (%s مريض).', v_effective_capacity));
  END IF;

  -- 4b. Destination service is MANDATORY and must belong to the target clinic
  IF p_target_service_id IS NULL OR trim(p_target_service_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'يجب اختيار الخدمة في العيادة المحول إليها قبل تأكيد التحويل.');
  END IF;

  SELECT * INTO v_target_service
  FROM public.clinic_services
  WHERE id = p_target_service_id AND clinic_id = p_target_clinic_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'الخدمة المختارة غير تابعة للعيادة المحول إليها.');
  END IF;

  IF NOT v_target_service.is_active THEN
    RETURN jsonb_build_object('success', false, 'error', 'الخدمة المختارة غير مفعلة في العيادة المحول إليها.');
  END IF;

  -- exceptionOnly services may only land on their exception date.
  IF v_target_service.exception_only AND NOT v_is_service_exception_date THEN
    RETURN jsonb_build_object('success', false, 'error', format('الخدمة "%s" متاحة فقط في يوم الاستثناء المحدد.', v_target_service.name));
  END IF;

  -- Advance-booking horizon (one year), same as new bookings; a configured
  -- service exception date is an explicit override.
  IF v_target_date > v_today_cairo + INTERVAL '365 days' AND NOT v_is_service_exception_date THEN
    RETURN jsonb_build_object('success', false, 'error', 'الحجز المسبق متاح لمدة عام للخدمات القابلة للحجز.');
  END IF;

  -- Target-clinic booking start date (walk-in-only services exempt, as in
  -- the service layer; the trigger trg_enforce_clinic_booking_start_date
  -- remains the final guard on the UPDATE below).
  IF NOT v_target_service.is_walk_in_only
    AND v_target_clinic.booking_start_date IS NOT NULL
    AND v_target_date < v_target_clinic.booking_start_date THEN
    RETURN jsonb_build_object('success', false, 'error', 'لا يمكن تحويل الموعد إلى عيادة قبل تاريخ بدء الحجز.');
  END IF;

  -- On a service exception date the exception capacity applies instead of
  -- the regular daily capacity (same rule as the service layer).
  IF v_is_service_exception_date THEN
    IF to_regclass('public.clinic_service_exceptions') IS NOT NULL THEN
      SELECT exception_capacity INTO v_effective_service_capacity
      FROM public.clinic_service_exceptions
      WHERE service_id = p_target_service_id AND exception_date = v_target_date
      LIMIT 1;
    END IF;
    IF v_effective_service_capacity IS NULL THEN
      v_effective_service_capacity := v_target_service.exception_capacity;
    END IF;
  END IF;
  IF v_effective_service_capacity IS NULL THEN
    v_effective_service_capacity := v_target_service.max_daily_capacity;
  END IF;

  IF v_effective_service_capacity IS NOT NULL THEN
    SELECT COUNT(*) INTO v_current_service_booked
    FROM public.appointments
    WHERE clinic_id = p_target_clinic_id
      AND service_id = p_target_service_id
      AND appointment_date = v_target_date
      AND status != 'CANCELLED'
      AND id != v_apt.id;

    IF v_current_service_booked >= v_effective_service_capacity THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', format('اكتملت السعة اليومية لخدمة "%s" في العيادة المحول إليها (%s مريض). يرجى اختيار خدمة أخرى.', v_target_service.name, v_effective_service_capacity)
      );
    END IF;
  END IF;

  -- 5. Monotonic queue number for the target clinic
  SELECT COALESCE(MAX(queue_number), 0) + 1 INTO v_new_queue_number
  FROM public.appointments
  WHERE clinic_id = p_target_clinic_id
    AND appointment_date = v_target_date;

  v_transfer_note := format('تم التحويل من عيادة [%s] إلى عيادة [%s] - خدمة [%s] برقم دور جديد (#%s). التاريخ: %s ← %s. السبب: %s',
    v_apt.clinic_name, v_target_clinic.name, v_target_service.name, v_new_queue_number, v_apt.appointment_date, v_target_date, COALESCE(p_reason, 'تحويل طبي داخلي'));

  -- 5b. Cross-clinic duplicate guard: another active booking for the same
  --     phone + DOB (or legacy normalized name) + day must block the transfer.
  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.id != v_apt.id
      AND a.phone_number = v_apt.phone_number
      AND a.appointment_date = v_target_date
      AND a.status != 'CANCELLED'
      AND (
        (v_apt.date_of_birth IS NOT NULL AND a.date_of_birth IS NOT NULL
          AND a.date_of_birth = v_apt.date_of_birth)
        OR ((v_apt.date_of_birth IS NULL OR a.date_of_birth IS NULL)
          AND public.normalize_patient_name(a.patient_name) = public.normalize_patient_name(v_apt.patient_name))
      )
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'يوجد حجز بنفس الرقم لنفس الميلاد. لا يمكن التحويل لوجود حجز نشط آخر بنفس الرقم والميلاد في هذا اليوم.');
  END IF;

  -- 6. Atomic update; the cross-clinic unique index can reject legacy
  --    same-child-same-day data with a friendly message instead of a 500.
  BEGIN
    UPDATE public.appointments
    SET clinic_id = v_target_clinic.id,
        clinic_name = v_target_clinic.name,
        service_id = v_target_service.id,
        service_name = v_target_service.name,
        appointment_date = v_target_date,
        queue_number = v_new_queue_number,
        status = 'CONFIRMED',
        updated_at = v_now
    WHERE id = v_apt.id;

    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('success', false, 'error', 'يوجد حجز بنفس الرقم لنفس الميلاد. لا يمكن التحويل لوجود حجز نشط آخر بنفس الرقم والميلاد في هذا اليوم.');
  END;

  IF v_rows_updated != 1 THEN
    RAISE EXCEPTION 'فشل تحويل الحجز في قاعدة البيانات.';
  END IF;

  -- 7. Status history
  INSERT INTO public.appointment_status_history (
    appointment_id,
    status,
    note,
    updated_by
  ) VALUES (
    v_apt.id,
    'CONFIRMED',
    v_transfer_note,
    v_staff_record.full_name
  );

  RETURN jsonb_build_object(
    'success', true,
    'appointment', jsonb_build_object(
      'id', v_apt.id,
      'reference_number', v_apt.reference_number,
      'clinic_id', v_target_clinic.id,
      'clinic_name', v_target_clinic.name,
      'service_id', v_target_service.id,
      'service_name', v_target_service.name,
      'patient_name', v_apt.patient_name,
      'phone_number', v_apt.phone_number,
      'appointment_date', v_target_date,
      'status', 'CONFIRMED',
      'queue_number', v_new_queue_number,
      'updated_at', v_now
    )
  );
END;
$$;

-- New 6-param overload only. The 5-param overload is intentionally kept:
-- do NOT add a DROP for it here.
REVOKE ALL ON FUNCTION public.transfer_appointment_clinic_atomic(TEXT, TEXT, TEXT, UUID, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_appointment_clinic_atomic(TEXT, TEXT, TEXT, UUID, TEXT, DATE) TO authenticated, service_role;
