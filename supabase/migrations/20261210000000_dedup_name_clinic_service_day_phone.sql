-- ------------------------------------------------------------------------
-- Duplicate rule change (owner decision, 2026-12-10): block ONLY the same
-- exact name + same clinic + same service + same day + same phone.
-- Date of birth is NOT part of the key at all.
--
-- Replaces the old rule (one active booking per phone + DOB + day, with a
-- normalized-name fallback when DOB was missing), which wrongly blocked
-- twins: twins share the guardian phone and the date of birth, so the
-- second twin's booking was rejected. Under the new rule twins pass
-- (different names), and the same child in a different service or a
-- different clinic on the same day is allowed — the block is per
-- (name + clinic + service + day + phone) only. Names compare normalized
-- (public.normalize_patient_name) so Arabic letter variants (أ/ا, ة/ه)
-- and extra spaces count as the same name.
--
-- FILE ONLY — apply manually in the Supabase SQL Editor; there is no
-- automatic migration runner in this project.
--
-- This file redefines BOTH live RPCs with the rule (full bodies, copied
-- from 20261209000000_gi_follow_up_exception_capacity.sql — the exception-
-- capacity logic from PR #47 is preserved VERBATIM; only the duplicate
-- sections and the unique-violation messages changed):
--   * book_appointment_atomic (step 5 + step-11 handler) — new bookings,
--     online and walk-in (walk-in goes through the same RPC);
--   * transfer_appointment_clinic_atomic 6-param (step 5b + step-6 handler)
--     — transfers into the target clinic/service/date. The 5-param overload
--     (20261113000000) has NO caller in the codebase and is intentionally
--     left untouched (and NOT dropped).
-- Then it swaps the database-level backstop: the new partial unique index
-- on (clinic_id, service_id, phone_number,
-- public.normalize_patient_name(patient_name), appointment_date) replaces
-- the legacy indexes, which contradict the new rule:
--   * idx_unique_active_apt_per_phone_dob_day (phone+DOB+day) would still
--     block twins at insert time;
--   * idx_unique_active_apt_per_phone_name_day (phone+name+day, DOB null)
--     would still block the same child in another clinic;
--   * idx_unique_active_apt_per_phone_patient_clinic_day (clinic+phone+
--     name+day) would still block the same child in another service;
--   * idx_unique_active_apt_per_phone_clinic_day (clinic+phone+day), if it
--     still exists, would still block any second booking on the same phone
--     in the same clinic on the same day.
-- The RPC changes and the index swap are SEPARATE sections of this file
-- (see "INDEX SWAP" below) so either can be applied on its own.
--
-- LIVE BLOCKER (read before applying): the new index CANNOT be created
-- while two existing active pairs violate the new key (same name +
-- clinic + service + day + phone, different DOBs — found by read-only SQL
-- 2026-12-10; the old DOB-based rule correctly did not block them):
--   * Group A — GI, 2026-12-19, سليم محمود نصر بكر, 01098107294:
--     BSCH-1278 (DOB 2026-12-10) + BSCH-1279 (DOB 2023-02-10), both
--     PENDING_REVIEW.
--   * Group B — nutrition, 2026-12-16, محمد صبري عيد هلال, 01143327657:
--     BSCH-1069 (DOB 2015-09-10) + BSCH-1070 (DOB 2026-11-10), both
--     CONFIRMED.
-- One booking per pair must be cancelled (owner's choice, via the official
-- cancellation flow) BEFORE the new index can be created. Do NOT cancel,
-- delete, or modify any live booking from this migration.
-- What happens if this file is applied while the pairs still exist:
--   * the two RPCs ARE replaced — the new rule takes effect at submit;
--   * the index section RAISES A NOTICE naming the conflicting group
--     count, SKIPS creating the new index, and KEEPS the old indexes
--     (it never drops an old index unless the new one is valid);
--   * consequence: while the old indexes stand, the old phone+DOB+day
--     index still rejects twin bookings at insert time (the RPC allows
--     them, the stale index rejects them with a generic conflict
--     message). Re-run ONLY the index section after the pairs are
--     resolved and the swap completes.
--
-- APPLY ORDER (when the pairs are resolved): apply this whole file once,
-- then merge the matching code PR. Order:
--   1. Cancel one booking per pair (owner's choice) — only if not done.
--   2. Apply this file in the SQL Editor (single run: both functions +
--      index swap). Expect: "Success", plus a NOTICE only if conflicts
--      remain.
--   3. Merge the code PR.
--   4. Live-verify (endpoint + booking page + Turnstile gates).
--
-- VERIFICATION (in the SQL Editor, read-only first):
--   * Before: SELECT count(*) FROM public.appointments;  — note the count.
--   * Apply the file. After: same count — it MUST NOT change (no data
--     rewrite; only function bodies and indexes change).
--   * Find the live conflicting groups under the new key (expect the two
--     known pairs until they are resolved, else zero rows):
--       SELECT clinic_id, service_id, phone_number,
--         public.normalize_patient_name(patient_name) AS name,
--         appointment_date, count(*) AS n,
--         string_agg(reference_number, ', ') AS refs
--       FROM public.appointments WHERE status <> 'CANCELLED'
--       GROUP BY clinic_id, service_id, phone_number,
--         public.normalize_patient_name(patient_name), appointment_date
--       HAVING count(*) > 1;
--   * New-rule check in the live function body:
--       SELECT position('a.service_id = p_service_id' in pg_get_functiondef(oid)) > 0
--         AS has_new_dedup FROM pg_proc WHERE proname = 'book_appointment_atomic'
--         AND pg_get_function_identity_arguments(oid) LIKE '%p_staff_user_id%';
--     Expect true. (The old DOB-equality duplicate check must be gone from
--     both function bodies.)
--   * Rolled-back RPC probes (create nothing — the transactions roll back,
--     so no live booking is ever written; use dummy children that do not
--     exist live):
--       a) same child, same service, same day: book once, then book the
--          identical child again in the same transaction — the second call
--          must return the new duplicate error.
--       b) twins: book child A, then child B with a DIFFERENT name but the
--          same phone + DOB + clinic + service + day — the second call
--          must return success:true.
--     (The same scenarios are proven by the repo tests
--     lib/dedupNameClinicServiceDayPhone.test.ts, which run the same rule
--     through the in-memory store.)
--   * The queue number is intentionally untouched: it stays the per-day
--     sequence over ALL appointments of that clinic+day.
-- ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.book_appointment_atomic(
  p_clinic_id TEXT,
  p_patient_name TEXT,
  p_phone_number TEXT,
  p_patient_age TEXT DEFAULT NULL,
  p_patient_address TEXT DEFAULT NULL,
  p_appointment_date DATE DEFAULT NULL,
  p_appointment_time TEXT DEFAULT '09:00',
  p_reference_number TEXT DEFAULT NULL,
  p_service_id TEXT DEFAULT NULL,
  p_guardian_national_id TEXT DEFAULT NULL,
  p_staff_user_id UUID DEFAULT NULL,
  p_date_of_birth DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic RECORD;
  v_service RECORD;
  v_service_name TEXT;
  v_schedule RECORD;
  v_effective_capacity INTEGER;
  v_effective_service_capacity INTEGER;
  v_is_service_exception_date BOOLEAN := FALSE;
  v_current_clinic_booked INTEGER;
  v_current_service_booked INTEGER;
  v_queue_number INTEGER;
  v_ref TEXT;
  v_new_appointment RECORD;
  v_is_staff BOOLEAN := FALSE;
  v_staff_record RECORD;
  v_staff_name TEXT := NULL;
  v_initial_status appointment_status;
  v_clean_phone TEXT;
  v_clean_name TEXT;
  v_normalized_name TEXT;
  v_patient_age TEXT;
  v_dow INTEGER;
  v_retries INTEGER := 0;
  v_today_cairo DATE := (timezone('Africa/Cairo', now()))::date;
  v_next_val BIGINT;
  v_constraint_name TEXT;
BEGIN
  -- 1. Clean & validate inputs
  v_clean_phone := regexp_replace(trim(COALESCE(p_phone_number, '')), '\s+', '', 'g');
  v_clean_name := trim(COALESCE(p_patient_name, ''));
  v_normalized_name := public.normalize_patient_name(v_clean_name);

  IF v_clean_phone !~ '^01[0125][0-9]{8}$' THEN
    RETURN jsonb_build_object('success', false, 'error', 'رقم الهاتف غير صحيح. يجب أن يتكون من 11 رقماً ويبدأ بـ (010, 011, 012, 015).');
  END IF;

  IF length(v_clean_name) < 5 OR array_length(regexp_split_to_array(v_clean_name, '\s+'), 1) < 2 THEN
    RETURN jsonb_build_object('success', false, 'error', 'يرجى إدخال اسم المريض ثنائي على الأقل.');
  END IF;

  IF p_appointment_date IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'تاريخ الموعد مطلوب.');
  END IF;

  IF p_appointment_date < v_today_cairo THEN
    RETURN jsonb_build_object('success', false, 'error', 'لا يمكن حجز موعد في تاريخ سابق.');
  END IF;

  IF p_appointment_date > (v_today_cairo + CASE WHEN EXISTS (
       SELECT 1 FROM public.clinic_services cs
       WHERE cs.id = p_service_id
         AND cs.clinic_id = p_clinic_id
         AND cs.is_active = true
         AND cs.is_walk_in_only = false
     ) THEN INTERVAL '365 days' ELSE INTERVAL '30 days' END)
     AND NOT EXISTS (
       SELECT 1 FROM public.clinic_services cs
       WHERE cs.id = p_service_id
         AND cs.clinic_id = p_clinic_id
         AND cs.is_active = true
         AND cs.exception_date = p_appointment_date
     ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'الحجز المسبق متاح لمدة عام للخدمات القابلة للحجز.');
  END IF;

  -- 1b. Date of birth validation; age is ALWAYS derived server-side from DOB
  IF p_date_of_birth IS NOT NULL THEN
    IF p_date_of_birth > v_today_cairo THEN
      RETURN jsonb_build_object('success', false, 'error', 'تاريخ الميلاد لا يمكن أن يكون في المستقبل.');
    END IF;
    IF p_date_of_birth < DATE '1900-01-01' THEN
      RETURN jsonb_build_object('success', false, 'error', 'تاريخ الميلاد غير منطقي، يرجى مراجعة شهادة الميلاد.');
    END IF;
    IF p_date_of_birth > p_appointment_date THEN
      RETURN jsonb_build_object('success', false, 'error', 'تاريخ الميلاد بعد تاريخ الكشف، يرجى مراجعة التاريخين.');
    END IF;
    IF age(p_appointment_date, p_date_of_birth) > INTERVAL '18 years' THEN
      RETURN jsonb_build_object('success', false, 'error', 'مستشفى الأطفال التخصصي يستقبل الحالات حتى عمر 18 سنة فقط عند تاريخ الكشف.');
    END IF;
    v_patient_age := public.format_patient_age(p_date_of_birth, p_appointment_date);
  ELSE
    v_patient_age := NULLIF(trim(COALESCE(p_patient_age, '')), '');
  END IF;

  -- 2. Concurrency safety: clinic+date lock, then patient+date lock so the
  --    duplicate check is serialized per child per day. The check itself is
  --    keyed on name + clinic + service + day + phone (owner rule
  --    2026-12-10); the locks are a conservative superset of that key and
  --    are intentionally unchanged.
  PERFORM pg_advisory_xact_lock(hashtext('booking_' || p_clinic_id || '_' || p_appointment_date::text));
  PERFORM pg_advisory_xact_lock(hashtext('patient_day_' || v_clean_phone || '_' || p_appointment_date::text));

  -- 3. Validate clinic
  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'العيادة المختارة غير موجودة.');
  END IF;

  IF NOT v_clinic.is_active THEN
    RETURN jsonb_build_object('success', false, 'error', 'العيادة المختارة غير مفعلة للحجز حالياً.');
  END IF;

  -- 4. Calendar exceptions & weekly schedule precedence
  SELECT * INTO v_schedule FROM public.clinic_schedules
  WHERE clinic_id = p_clinic_id AND schedule_date = p_appointment_date;

  IF FOUND THEN
    IF v_schedule.is_closed THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'العيادة مغلقة في هذا اليوم' || COALESCE(': ' || v_schedule.closure_reason, ' نظراً لعطلة رسمية أو ظرف طارئ.')
      );
    END IF;
    v_effective_capacity := COALESCE(v_schedule.max_capacity, v_clinic.max_daily_slots);
  ELSE
    v_dow := EXTRACT(DOW FROM p_appointment_date)::INTEGER;
    IF NOT (v_dow = ANY(v_clinic.days_of_week))
       AND NOT EXISTS (
         SELECT 1 FROM public.clinic_services cs
         WHERE cs.id = p_service_id
           AND cs.clinic_id = p_clinic_id
           AND cs.is_active = true
           AND cs.exception_date = p_appointment_date
       ) THEN
      RETURN jsonb_build_object('success', false, 'error', 'العيادة لا تعمل في هذا اليوم (عطلة أسبوعية).');
    END IF;
    v_effective_capacity := v_clinic.max_daily_slots;
  END IF;

  -- 5. Duplicate reservation check (owner rule, 2026-12-10): ONE active
  --    booking per (same exact name + same clinic + same service + same
  --    day + same phone). Date of birth is NOT part of the key: twins
  --    (different names) pass even with the same phone, clinic, service
  --    and day, and the same child in a different service or clinic on
  --    the same day is allowed. Names compare normalized
  --    (public.normalize_patient_name) so Arabic letter variants (أ/ا,
  --    ة/ه) and extra spaces count as the same name.
  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.clinic_id = p_clinic_id
      AND a.service_id = p_service_id
      AND a.phone_number = v_clean_phone
      AND a.appointment_date = p_appointment_date
      AND a.status != 'CANCELLED'
      AND public.normalize_patient_name(a.patient_name) = v_normalized_name
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'يوجد حجز بنفس الاسم ونفس الخدمة في نفس اليوم بنفس الرقم.');
  END IF;

  -- 5b. Is this booking for a service exception date? A service has an
  --     exception on this date when either the exceptions table or the
  --     legacy exception_date column says so (same two sources as the
  --     transfer RPC and the service layer). On such a date the exception
  --     capacity is the ONLY limit for this service — the clinic daily
  --     capacity does not apply to this booking.
  v_is_service_exception_date := FALSE;
  IF to_regclass('public.clinic_service_exceptions') IS NOT NULL THEN
    v_is_service_exception_date := EXISTS (
      SELECT 1 FROM public.clinic_service_exceptions
      WHERE service_id = p_service_id AND exception_date = p_appointment_date
    );
  END IF;
  IF NOT v_is_service_exception_date THEN
    v_is_service_exception_date := EXISTS (
      SELECT 1 FROM public.clinic_services cs
      WHERE cs.id = p_service_id
        AND cs.clinic_id = p_clinic_id
        AND cs.is_active = true
        AND cs.exception_date = p_appointment_date
    );
  END IF;

  -- 6. Clinic daily capacity check — SKIPPED for a service exception date:
  --    on such a date the service's exception capacity is the ONLY limit
  --    (Ahmed 2026-12-09: the exception day is not linked to the clinic's
  --    count; e.g. GI follow-up books up to its 200 on 2027-02-22
  --    regardless of the clinic's 40/day). Exception-service bookings also
  --    do not consume clinic slots, so the count below excludes any
  --    appointment whose service has an exception on this date.
  IF NOT v_is_service_exception_date THEN
    SELECT COUNT(*) INTO v_current_clinic_booked
    FROM public.appointments a
    WHERE a.clinic_id = p_clinic_id
      AND a.appointment_date = p_appointment_date
      AND a.status != 'CANCELLED'
      AND NOT EXISTS (
        SELECT 1 FROM public.clinic_service_exceptions e
        WHERE e.service_id = a.service_id AND e.exception_date = p_appointment_date
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.clinic_services cs
        WHERE cs.id = a.service_id AND cs.exception_date = p_appointment_date
      );

    IF v_current_clinic_booked >= v_effective_capacity THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', format('عفواً، اكتملت السعة اليومية المتاحة للعيادة في هذا اليوم (%s مريض). يرجى اختيار موعد آخر.', v_effective_capacity)
      );
    END IF;
  END IF;

  -- 7. Service is MANDATORY and must be a real active service of this clinic.
  --    No default/substitute service is ever injected.
  IF p_service_id IS NULL OR trim(p_service_id) = '' THEN
    RETURN jsonb_build_object('success', false, 'error', 'يجب اختيار خدمة فعلية تابعة للعيادة قبل تسجيل الحجز.');
  END IF;

  SELECT * INTO v_service FROM public.clinic_services
  WHERE id = p_service_id AND clinic_id = p_clinic_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'الخدمة المختارة غير تابعة لهذه العيادة.');
  END IF;

  IF NOT v_service.is_active THEN
    RETURN jsonb_build_object('success', false, 'error', 'الخدمة المختارة غير مفعلة حالياً.');
  END IF;

  v_service_name := v_service.name;

  -- On a service exception date the exception capacity applies instead of
  -- the regular daily capacity (same rule as the transfer RPC and the
  -- service layer); otherwise the service's daily cap applies.
  IF v_is_service_exception_date THEN
    IF to_regclass('public.clinic_service_exceptions') IS NOT NULL THEN
      SELECT exception_capacity INTO v_effective_service_capacity
      FROM public.clinic_service_exceptions
      WHERE service_id = p_service_id AND exception_date = p_appointment_date
      LIMIT 1;
    END IF;
    IF v_effective_service_capacity IS NULL THEN
      v_effective_service_capacity := v_service.exception_capacity;
    END IF;
  END IF;
  IF v_effective_service_capacity IS NULL THEN
    v_effective_service_capacity := v_service.max_daily_capacity;
  END IF;

  IF v_effective_service_capacity IS NOT NULL THEN
    SELECT COUNT(*) INTO v_current_service_booked
    FROM public.appointments
    WHERE clinic_id = p_clinic_id
      AND service_id = p_service_id
      AND appointment_date = p_appointment_date
      AND status != 'CANCELLED';

    IF v_current_service_booked >= v_effective_service_capacity THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', format('عفواً، اكتملت السعة اليومية المتاحة لخدمة "%s" في هذا اليوم (%s مريض). يرجى اختيار تاريخ آخر أو خدمة بديلة.', v_service.name, v_effective_service_capacity)
      );
    END IF;
  END IF;

  -- 8. Monotonic queue number
  SELECT COALESCE(MAX(queue_number), 0) + 1 INTO v_queue_number
  FROM public.appointments
  WHERE clinic_id = p_clinic_id
    AND appointment_date = p_appointment_date;

  -- 9. Determine initial status & staff identity strictly
  IF p_staff_user_id IS NOT NULL THEN
    IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin') AND COALESCE(current_setting('request.jwt.claim.role', true), '') != 'service_role' THEN
      IF auth.uid() IS NULL OR auth.uid() != p_staff_user_id THEN
        RETURN jsonb_build_object('success', false, 'error', 'غير مصرح: لا يمكن تحديد هوية موظف مختلفة عن الجلسة الموثقة.');
      END IF;
    END IF;

    SELECT id, full_name, role, clinic_id INTO v_staff_record
    FROM public.staff_profiles
    WHERE id = p_staff_user_id AND is_active = true;

    IF FOUND THEN
      IF v_staff_record.role NOT IN ('ADMIN', 'RECEPTIONIST') THEN
        RETURN jsonb_build_object('success', false, 'error', 'المستخدم غير مصرح له بتسجيل الحجوزات المباشرة.');
      END IF;

      IF v_staff_record.role = 'RECEPTIONIST' AND v_staff_record.clinic_id IS NOT NULL AND v_staff_record.clinic_id != p_clinic_id THEN
        RETURN jsonb_build_object('success', false, 'error', 'موظف الاستقبال غير مصرح له بالتسجيل في عيادة أخرى غير العيادة المخصصة له.');
      END IF;

      v_is_staff := true;
      v_staff_name := v_staff_record.full_name;
    ELSE
      RETURN jsonb_build_object('success', false, 'error', 'حساب الموظف غير صالح أو غير نشط.');
    END IF;
  ELSIF auth.uid() IS NOT NULL THEN
    SELECT id, full_name, role, clinic_id INTO v_staff_record
    FROM public.staff_profiles
    WHERE id = auth.uid() AND is_active = true;

    IF FOUND THEN
      IF v_staff_record.role IN ('ADMIN', 'RECEPTIONIST') THEN
        IF v_staff_record.role = 'RECEPTIONIST' AND v_staff_record.clinic_id IS NOT NULL AND v_staff_record.clinic_id != p_clinic_id THEN
          RETURN jsonb_build_object('success', false, 'error', 'موظف الاستقبال غير مصرح له بالتسجيل في عيادة أخرى غير العيادة المخصصة له.');
        END IF;
        v_is_staff := true;
        v_staff_name := v_staff_record.full_name;
      END IF;
    END IF;
  END IF;

  IF v_is_staff THEN
    v_initial_status := 'CONFIRMED';
  ELSE
    v_initial_status := 'PENDING_REVIEW';
  END IF;

  -- 10. Database-generated reference number sequence
  v_next_val := nextval('public.seq_appointment_reference_number');
  v_ref := 'BSCH-' || CASE WHEN v_next_val < 10000 THEN lpad(v_next_val::text, 4, '0') ELSE v_next_val::text END;

  -- 11. Insert with collision retry and constraint discrimination
  LOOP
    BEGIN
      INSERT INTO public.appointments (
        reference_number,
        clinic_id,
        clinic_name,
        service_id,
        service_name,
        patient_name,
        phone_number,
        patient_age,
        date_of_birth,
        patient_address,
        guardian_national_id,
        appointment_date,
        appointment_time,
        status,
        queue_number
      ) VALUES (
        v_ref,
        v_clinic.id,
        v_clinic.name,
        v_service.id,
        v_service_name,
        v_clean_name,
        v_clean_phone,
        v_patient_age,
        p_date_of_birth,
        p_patient_address,
        p_guardian_national_id,
        p_appointment_date,
        COALESCE(p_appointment_time, '09:00'),
        v_initial_status,
        v_queue_number
      )
      RETURNING * INTO v_new_appointment;

      EXIT;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint_name = CONSTRAINT_NAME;

      IF v_constraint_name = 'appointments_reference_number_key'
         OR v_constraint_name = 'idx_appointments_ref'
         OR v_constraint_name LIKE '%reference_number%'
         OR v_constraint_name LIKE '%ref%' THEN
        v_retries := v_retries + 1;
        IF v_retries > 5 THEN
          RETURN jsonb_build_object('success', false, 'error', 'تعذر توليد رقم مرجعي فريد في الوقت الحالي. يرجى المحاولة مرة أخرى.');
        END IF;
        v_next_val := nextval('public.seq_appointment_reference_number');
        v_ref := 'BSCH-' || CASE WHEN v_next_val < 10000 THEN lpad(v_next_val::text, 4, '0') ELSE v_next_val::text END;
      ELSIF v_constraint_name = 'idx_unique_active_apt_per_name_service_clinic_day_phone' THEN
        RETURN jsonb_build_object('success', false, 'error', 'يوجد حجز بنفس الاسم ونفس الخدمة في نفس اليوم بنفس الرقم.');
      ELSE
        RETURN jsonb_build_object('success', false, 'error', 'يوجد تعارض مع حجز مسجل مسبقاً (' || COALESCE(v_constraint_name, 'unique violation') || ').');
      END IF;
    END;
  END LOOP;

  -- 12. Initial status history
  INSERT INTO public.appointment_status_history (
    appointment_id,
    status,
    updated_by,
    note
  ) VALUES (
    v_new_appointment.id,
    v_initial_status,
    COALESCE(v_staff_name, CASE WHEN v_is_staff THEN 'طاقم المستشفى' ELSE 'البوابة الإلكترونية' END),
    CASE WHEN v_is_staff THEN 'تسجيل حضوري مباشر من مكتب الاستقبال' ELSE 'طلب حجز إلكتروني جديد' END
  );

  RETURN jsonb_build_object(
    'success', true,
    'appointment', jsonb_build_object(
      'id', v_new_appointment.id,
      'reference_number', v_new_appointment.reference_number,
      'clinic_id', v_new_appointment.clinic_id,
      'clinic_name', v_new_appointment.clinic_name,
      'service_id', v_new_appointment.service_id,
      'service_name', v_new_appointment.service_name,
      'patient_name', v_new_appointment.patient_name,
      'phone_number', v_new_appointment.phone_number,
      'patient_age', v_new_appointment.patient_age,
      'date_of_birth', v_new_appointment.date_of_birth,
      'appointment_date', v_new_appointment.appointment_date,
      'appointment_time', v_new_appointment.appointment_time,
      'status', v_new_appointment.status,
      'queue_number', v_new_appointment.queue_number,
      'created_at', v_new_appointment.created_at
    )
  );
END;
$$;


REVOKE ALL ON FUNCTION public.book_appointment_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, UUID, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_appointment_atomic(TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, UUID, DATE) TO service_role;

-- ------------------------------------------------------------------------
-- transfer_appointment_clinic_atomic (6-param overload) — same rule:
-- on a target-service exception date the exception capacity is the ONLY
-- limit; the clinic-cap check is skipped and exception-service bookings
-- do not consume clinic slots. (Full body as in
-- 20261203000000_transfer_with_target_date.sql; the 5-param overload is
-- intentionally NOT touched and NOT dropped.)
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

  -- Clinic load on the target date, excluding the appointment itself (a
  -- same-clinic same-day transfer adds no net booking) AND excluding
  -- exception-service bookings: on a service exception date the exception
  -- capacity is the ONLY limit (Ahmed 2026-12-09), so those bookings do
  -- not consume clinic slots. The whole clinic check is skipped when the
  -- TARGET service itself has an exception on the target date.
  IF NOT v_is_service_exception_date THEN
    SELECT COUNT(*) INTO v_current_target_booked
    FROM public.appointments a
    WHERE a.clinic_id = p_target_clinic_id
      AND a.appointment_date = v_target_date
      AND a.status != 'CANCELLED'
      AND a.id != v_apt.id
      AND NOT EXISTS (
        SELECT 1 FROM public.clinic_service_exceptions e
        WHERE e.service_id = a.service_id AND e.exception_date = v_target_date
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.clinic_services cs
        WHERE cs.id = a.service_id AND cs.exception_date = v_target_date
      );

    IF v_current_target_booked >= v_effective_capacity THEN
      RETURN jsonb_build_object('success', false, 'error', format('سعة العيادة المحول إليها مكتملة في هذا اليوم (%s مريض).', v_effective_capacity));
    END IF;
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

  -- 5b. Duplicate guard (owner rule, 2026-12-10): another active booking
  --     for the same (name + phone) in the TARGET clinic + TARGET service
  --     + TARGET day must block the transfer. Date of birth is NOT part
  --     of the key: twins pass, and the same child in another service or
  --     clinic on that day is allowed.
  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.id != v_apt.id
      AND a.clinic_id = p_target_clinic_id
      AND a.service_id = v_target_service.id
      AND a.phone_number = v_apt.phone_number
      AND a.appointment_date = v_target_date
      AND a.status != 'CANCELLED'
      AND public.normalize_patient_name(a.patient_name) = public.normalize_patient_name(v_apt.patient_name)
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'يوجد حجز بنفس الاسم ونفس الخدمة في نفس اليوم بنفس الرقم. لا يمكن التحويل لوجود حجز نشط آخر بنفس الاسم والخدمة واليوم والرقم.');
  END IF;

  -- 6. Atomic update; the dedup unique index can reject a conflicting
  --    booking with a friendly message instead of a 500.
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
    RETURN jsonb_build_object('success', false, 'error', 'يوجد حجز بنفس الاسم ونفس الخدمة في نفس اليوم بنفس الرقم. لا يمكن التحويل لوجود حجز نشط آخر بنفس الاسم والخدمة واليوم والرقم.');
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

-- ------------------------------------------------------------------------
-- INDEX SWAP (separate section — re-runnable on its own after the pairs
-- are resolved): replace the legacy duplicate-guard indexes, which all
-- contradict the new rule, with the new partial unique index on
-- (clinic_id, service_id, phone_number,
-- public.normalize_patient_name(patient_name), appointment_date).
--
-- Legacy indexes dropped (only after the new one is verified valid):
--   * idx_unique_active_apt_per_phone_dob_day — phone+DOB+day; would
--     still block twins at insert time.
--   * idx_unique_active_apt_per_phone_name_day — phone+name+day (DOB
--     null); would still block the same child in another clinic.
--   * idx_unique_active_apt_per_phone_patient_clinic_day — clinic+phone+
--     name+day; would still block the same child in another service.
--   * idx_unique_active_apt_per_phone_clinic_day — clinic+phone+day, if
--     it still exists; would still block any second booking on the same
--     phone in the same clinic on the same day.
--
-- LIVE BLOCKER: this section does NOT fail when conflicting pairs still
-- exist — it raises a NOTICE naming the conflicting group count, skips
-- creating the new index, and keeps every old index. Re-run ONLY this
-- section after cancelling one booking per conflicting pair.
-- ------------------------------------------------------------------------
DO $$
DECLARE
  v_new_valid BOOLEAN;
  v_conflict_groups INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_conflict_groups FROM (
    SELECT 1 FROM public.appointments
    WHERE status != 'CANCELLED'
    GROUP BY clinic_id, service_id, phone_number,
      public.normalize_patient_name(patient_name), appointment_date
    HAVING COUNT(*) > 1
  ) conflicts;

  IF v_conflict_groups > 0 THEN
    RAISE NOTICE 'BSCH dedup index: % active group(s) still violate the new key (same name + clinic + service + day + phone). The new index was NOT created and the old indexes were kept. Cancel one booking per pair through the official cancellation flow, then re-run ONLY the index section of this file.', v_conflict_groups;
  ELSE
    BEGIN
      CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_apt_per_name_service_clinic_day_phone
        ON public.appointments (
          clinic_id,
          service_id,
          phone_number,
          public.normalize_patient_name(patient_name),
          appointment_date
        )
        WHERE (status != 'CANCELLED');
    EXCEPTION WHEN unique_violation THEN
      RAISE NOTICE 'BSCH dedup index: CREATE failed with a unique violation (a conflicting booking appeared concurrently). Cancel one booking per conflicting pair, then re-run ONLY the index section of this file.';
    END;
  END IF;

  -- Safe swap: drop the legacy indexes ONLY after the new one is verified
  -- valid (same pattern as migration 20261113000000).
  SELECT i.indisvalid INTO v_new_valid
  FROM pg_class c
  JOIN pg_index i ON i.indexrelid = c.oid
  WHERE c.relname = 'idx_unique_active_apt_per_name_service_clinic_day_phone';

  IF v_new_valid THEN
    DROP INDEX IF EXISTS public.idx_unique_active_apt_per_phone_dob_day;
    DROP INDEX IF EXISTS public.idx_unique_active_apt_per_phone_name_day;
    DROP INDEX IF EXISTS public.idx_unique_active_apt_per_phone_patient_clinic_day;
    DROP INDEX IF EXISTS public.idx_unique_active_apt_per_phone_clinic_day;
  ELSE
    RAISE WARNING 'BSCH dedup index: the new index is not valid. The previous duplicate-guard indexes were preserved.';
  END IF;
END;
$$;
