-- ============================================================
-- 36_security_and_performance_hardening.sql
-- Comprehensive Security (RLS, Triggers, RPC Hardening),
-- Timezone (Asia/Tashkent UTC+5), and Performance Indexes
-- ============================================================

-- 1. Harden is_admin() with COALESCE and search_path
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid();
  RETURN COALESCE(v_role = 'admin', FALSE);
END;
$$;

-- 2. Add dtm_free_used & non-negative coins constraint to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS dtm_free_used BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_coins_non_negative'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_coins_non_negative CHECK (coins >= 0);
  END IF;
END $$;

-- 3. Protect sensitive columns on public.profiles from direct client UPDATE
CREATE OR REPLACE FUNCTION public.guard_profiles_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow trusted SECURITY DEFINER RPCs, service_role, postgres, and admins
  IF current_setting('app.allow_protected_profile_update', true) = 'true'
     OR current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin')
     OR auth.uid() IS NULL
     OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  -- Block direct tampering with privileged/economy columns by regular users
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.coins IS DISTINCT FROM OLD.coins
     OR NEW.rating_score IS DISTINCT FROM OLD.rating_score
     OR NEW.streak_count IS DISTINCT FROM OLD.streak_count
     OR NEW.longest_streak IS DISTINCT FROM OLD.longest_streak
     OR NEW.last_visit_date IS DISTINCT FROM OLD.last_visit_date
     OR NEW.last_claimed_date IS DISTINCT FROM OLD.last_claimed_date
     OR NEW.referred_by IS DISTINCT FROM OLD.referred_by
     OR NEW.dtm_free_used IS DISTINCT FROM OLD.dtm_free_used THEN
    RAISE EXCEPTION 'Forbidden: cannot modify protected profile fields directly';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profiles_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_sensitive_columns();

-- 4. Atomic Server-Side RPCs for Streak, Daily Reward, DTM Calculator, Admin Coin Adjust

CREATE OR REPLACE FUNCTION public.record_daily_visit()
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::DATE;
  v_yesterday DATE := ((NOW() AT TIME ZONE 'Asia/Tashkent')::DATE - 1);
  v_profile public.profiles;
  v_new_streak INTEGER;
  v_new_longest INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  IF v_profile.last_visit_date = v_today THEN
    RETURN v_profile;
  END IF;

  IF v_profile.last_visit_date = v_yesterday THEN
    v_new_streak := COALESCE(v_profile.streak_count, 0) + 1;
  ELSE
    v_new_streak := 1;
  END IF;

  v_new_longest := GREATEST(v_new_streak, COALESCE(v_profile.longest_streak, 0));

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  UPDATE public.profiles
  SET streak_count = v_new_streak,
      longest_streak = v_new_longest,
      last_visit_date = v_today,
      updated_at = NOW()
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_daily_reward()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::DATE;
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'Unauthorized');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'Profile not found');
  END IF;

  IF v_profile.last_claimed_date = v_today THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'already_claimed');
  END IF;

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  UPDATE public.profiles
  SET coins = COALESCE(coins, 0) + 1,
      last_claimed_date = v_today,
      updated_at = NOW()
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN jsonb_build_object('success', TRUE, 'profile', to_jsonb(v_profile));
END;
$$;

CREATE OR REPLACE FUNCTION public.use_dtm_calculator(p_cost INTEGER DEFAULT 10)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'Unauthorized');
  END IF;

  IF p_cost < 0 THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'Invalid cost');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'Profile not found');
  END IF;

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  IF COALESCE(v_profile.dtm_free_used, FALSE) = FALSE THEN
    UPDATE public.profiles
    SET dtm_free_used = TRUE,
        updated_at = NOW()
    WHERE id = v_uid
    RETURNING * INTO v_profile;

    RETURN jsonb_build_object('success', TRUE, 'was_free', TRUE, 'coins', v_profile.coins);
  END IF;

  IF COALESCE(v_profile.coins, 0) < p_cost THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'insufficient_coins', 'coins', v_profile.coins);
  END IF;

  UPDATE public.profiles
  SET coins = coins - p_cost,
      updated_at = NOW()
  WHERE id = v_uid
  RETURNING * INTO v_profile;

  RETURN jsonb_build_object('success', TRUE, 'was_free', FALSE, 'coins', v_profile.coins);
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_user_coins(p_target_user_id UUID, p_delta INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_coins INTEGER;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin only';
  END IF;

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  UPDATE public.profiles
  SET coins = GREATEST(0, COALESCE(coins, 0) + p_delta),
      updated_at = NOW()
  WHERE id = p_target_user_id
  RETURNING coins INTO v_new_coins;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', FALSE, 'error', 'User not found');
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'coins', v_new_coins);
END;
$$;

-- 5. Harden Existing RPCs (Auth, FOR UPDATE locks, Asia/Tashkent timezone)

-- 5a. get_admin_stats (require admin + Tashkent timezone + full revenue series)
DROP FUNCTION IF EXISTS public.get_admin_stats();
CREATE OR REPLACE FUNCTION public.get_admin_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today_uz DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::DATE;
  result JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT jsonb_build_object(
    'total_users', (SELECT COUNT(*) FROM public.profiles),
    'total_courses', (SELECT COUNT(*) FROM public.courses),
    'total_lessons', (SELECT COUNT(*) FROM public.lessons),
    'total_coins_in_circulation', (SELECT COALESCE(SUM(coins), 0) FROM public.profiles),
    'active_streaks', (SELECT COUNT(*) FROM public.profiles WHERE streak_count > 0),
    'total_revenue', (SELECT COALESCE(SUM(package_price), 0) FROM public.coin_requests WHERE status = 'approved'),
    'revenue_weekly', (
      SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) FROM (
        SELECT to_char(d, 'DD.MM') AS label, COALESCE(SUM(r.package_price), 0) AS amount
        FROM generate_series(v_today_uz - INTERVAL '6 days', v_today_uz, '1 day') d
        LEFT JOIN public.coin_requests r
          ON (r.created_at AT TIME ZONE 'Asia/Tashkent')::DATE = d::DATE
         AND r.status = 'approved'
        GROUP BY d ORDER BY d
      ) t
    ),
    'revenue_monthly', (
      SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) FROM (
        SELECT to_char(d, 'DD.MM') AS label, COALESCE(SUM(r.package_price), 0) AS amount
        FROM generate_series(v_today_uz - INTERVAL '29 days', v_today_uz, '1 day') d
        LEFT JOIN public.coin_requests r
          ON (r.created_at AT TIME ZONE 'Asia/Tashkent')::DATE = d::DATE
         AND r.status = 'approved'
        GROUP BY d ORDER BY d
      ) t
    ),
    'revenue_yearly', (
      SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) FROM (
        SELECT to_char(d, 'MM/YY') AS label, COALESCE(SUM(r.package_price), 0) AS amount
        FROM generate_series(date_trunc('month', v_today_uz - INTERVAL '11 months'), date_trunc('month', v_today_uz), '1 month') d
        LEFT JOIN public.coin_requests r
          ON date_trunc('month', r.created_at AT TIME ZONE 'Asia/Tashkent') = d
         AND r.status = 'approved'
        GROUP BY d ORDER BY d
      ) t
    )
  ) INTO result;

  RETURN result;
END;
$$;

-- 5b. pay_daily_quiz_fee (strict auth.uid() check + FOR UPDATE)
CREATE OR REPLACE FUNCTION public.pay_daily_quiz_fee(p_user_id UUID, p_fee INT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_coins INT;
BEGIN
  IF v_uid IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_fee IS NULL OR p_fee <= 0 THEN
    RETURN TRUE;
  END IF;

  SELECT coins INTO v_coins FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF v_coins IS NULL OR v_coins < p_fee THEN
    RETURN FALSE;
  END IF;

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  UPDATE public.profiles
  SET coins = coins - p_fee,
      updated_at = NOW()
  WHERE id = v_uid;

  RETURN TRUE;
END;
$$;

-- 5c. unlock_lesson_with_coins (FOR UPDATE lock + search_path + RETURNS BOOLEAN)
DROP FUNCTION IF EXISTS public.unlock_lesson_with_coins(UUID);
CREATE OR REPLACE FUNCTION public.unlock_lesson_with_coins(p_lesson_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_coin_price INTEGER;
  v_user_coins INTEGER;
  v_course_id UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Tizimga kirmagansiz (Not authenticated)';
  END IF;

  SELECT coin_price, course_id INTO v_coin_price, v_course_id
  FROM public.lessons
  WHERE id = p_lesson_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dars topilmadi';
  END IF;

  IF COALESCE(v_coin_price, 0) <= 0 THEN
    INSERT INTO public.user_access (user_id, lesson_id)
    VALUES (v_user_id, p_lesson_id)
    ON CONFLICT DO NOTHING;
    RETURN TRUE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_access
    WHERE user_id = v_user_id AND (lesson_id = p_lesson_id OR course_id = v_course_id)
  ) THEN
    RETURN TRUE;
  END IF;

  SELECT coins INTO v_user_coins
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;

  IF COALESCE(v_user_coins, 0) < v_coin_price THEN
    RAISE EXCEPTION 'Coin yetarli emas';
  END IF;

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  UPDATE public.profiles
  SET coins = coins - v_coin_price,
      updated_at = NOW()
  WHERE id = v_user_id AND coins >= v_coin_price;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Coin yetarli emas';
  END IF;

  INSERT INTO public.user_access (user_id, lesson_id)
  VALUES (v_user_id, p_lesson_id)
  ON CONFLICT DO NOTHING;

  RETURN TRUE;
END;
$$;

-- 5d. handle_referral (FOR UPDATE lock + search_path + RETURNS BOOLEAN)
DROP FUNCTION IF EXISTS public.handle_referral(UUID);
CREATE OR REPLACE FUNCTION public.handle_referral(p_referred_by_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_user_id UUID := auth.uid();
  v_already_referred UUID;
BEGIN
  IF v_new_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF v_new_user_id = p_referred_by_id THEN
    RETURN FALSE;
  END IF;

  SELECT referred_by INTO v_already_referred
  FROM public.profiles
  WHERE id = v_new_user_id
  FOR UPDATE;

  IF v_already_referred IS NOT NULL THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_referred_by_id) THEN
    RETURN FALSE;
  END IF;

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  UPDATE public.profiles
  SET referred_by = p_referred_by_id,
      coins = COALESCE(coins, 0) + 10,
      updated_at = NOW()
  WHERE id = v_new_user_id;

  UPDATE public.profiles
  SET coins = COALESCE(coins, 0) + 15,
      updated_at = NOW()
  WHERE id = p_referred_by_id;

  RETURN TRUE;
END;
$$;

-- 5e. finish_daily_quiz_attempt: disallow direct user UPDATE on daily_quiz_attempts + validate score
DROP POLICY IF EXISTS "Users can update their own attempts" ON public.daily_quiz_attempts;
DROP FUNCTION IF EXISTS public.finish_daily_quiz_attempt(UUID, INT, INT);
DROP FUNCTION IF EXISTS public.finish_daily_quiz_attempt(UUID, INT, BIGINT);

CREATE OR REPLACE FUNCTION public.finish_daily_quiz_attempt(
  p_attempt_id UUID,
  p_score INT,
  p_time_ms BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_attempt RECORD;
  v_max_questions INT;
  v_safe_score INT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT a.*, dq.questions
  INTO v_attempt
  FROM public.daily_quiz_attempts a
  JOIN public.daily_quizzes dq ON dq.id = a.daily_quiz_id
  WHERE a.id = p_attempt_id AND a.user_id = v_user_id
  FOR UPDATE OF a;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;

  IF v_attempt.completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Attempt already completed';
  END IF;

  v_max_questions := COALESCE(jsonb_array_length(v_attempt.questions), 50);
  v_safe_score := LEAST(GREATEST(COALESCE(p_score, 0), 0), v_max_questions);

  UPDATE public.daily_quiz_attempts
  SET score = v_safe_score,
      time_taken_ms = GREATEST(COALESCE(p_time_ms, 0), 0),
      completed_at = NOW()
  WHERE id = p_attempt_id;

  PERFORM set_config('app.allow_protected_profile_update', 'true', true);

  UPDATE public.profiles
  SET rating_score = COALESCE(rating_score, 0) + v_safe_score,
      updated_at = NOW()
  WHERE id = v_user_id;

  RETURN TRUE;
END;
$$;

-- 5f. bot_verify_parent_phone (link ALL children with matching phone, not LIMIT 1)
DROP FUNCTION IF EXISTS public.bot_verify_parent_phone(TEXT[], BIGINT);
CREATE OR REPLACE FUNCTION public.bot_verify_parent_phone(
  p_phones TEXT[],
  p_tg_id BIGINT
)
RETURNS TABLE (parent_id UUID, student_name TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.crm_parents
  SET telegram_chat_id = p_tg_id,
      is_verified = TRUE,
      verified_at = NOW()
  WHERE phone = ANY(p_phones);

  RETURN QUERY
  SELECT p.id AS parent_id, s.full_name::TEXT AS student_name
  FROM public.crm_parents p
  JOIN public.crm_students s ON s.id = p.student_id
  WHERE p.phone = ANY(p_phones) AND p.telegram_chat_id = p_tg_id;
END;
$$;

-- 5g. Fix UTC vs Asia/Tashkent (UTC+5) timezone bug in get_groups_needing_reminder
DROP FUNCTION IF EXISTS public.get_groups_needing_reminder();
CREATE OR REPLACE FUNCTION public.get_groups_needing_reminder()
RETURNS TABLE (
  group_id         UUID,
  group_name       TEXT,
  end_time         TEXT,
  attendance_count BIGINT,
  student_count    BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now_uz     TIMESTAMP := NOW() AT TIME ZONE 'Asia/Tashkent';
  v_today_uz   DATE      := v_now_uz::DATE;
  v_dow        INT       := EXTRACT(DOW FROM v_now_uz)::INT;
  v_day_names  TEXT[];
BEGIN
  v_day_names := CASE v_dow
    WHEN 1 THEN ARRAY['Dushanba',  'Du', 'Mon', 'Monday']
    WHEN 2 THEN ARRAY['Seshanba',  'Se', 'Tue', 'Tuesday']
    WHEN 3 THEN ARRAY['Chorshanba','Ch', 'Wed', 'Wednesday']
    WHEN 4 THEN ARRAY['Payshanba', 'Pa', 'Thu', 'Thursday']
    WHEN 5 THEN ARRAY['Juma',      'Ju', 'Fri', 'Friday']
    WHEN 6 THEN ARRAY['Shanba',    'Sh', 'Sat', 'Saturday']
    WHEN 0 THEN ARRAY['Yakshanba', 'Ya', 'Sun', 'Sunday']
  END;

  RETURN QUERY
  SELECT
    g.id AS group_id,
    g.name AS group_name,
    g.end_time AS end_time,
    (
      SELECT COUNT(*) FROM public.crm_attendance a
      WHERE a.group_id = g.id AND a.lesson_date = v_today_uz
    ) AS attendance_count,
    (
      SELECT COUNT(*) FROM public.crm_students s
      WHERE s.group_id = g.id AND s.is_active = TRUE
    ) AS student_count
  FROM public.crm_groups g
  WHERE g.is_active = TRUE
    AND g.end_time IS NOT NULL
    AND g.end_time ~ '^\d{1,2}:\d{2}$'
    AND g.schedule_days && v_day_names
    AND (
      ((v_today_uz::TEXT || ' ' || g.end_time)::TIMESTAMP AT TIME ZONE 'Asia/Tashkent')
        - INTERVAL '15 minutes' <= NOW()
      AND
      ((v_today_uz::TEXT || ' ' || g.end_time)::TIMESTAMP AT TIME ZONE 'Asia/Tashkent')
        + INTERVAL '30 minutes' >= NOW()
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.attendance_reminders ar
      WHERE ar.group_id = g.id AND ar.reminder_date = v_today_uz
    );
END;
$$;

-- 5h. Fix timezone in get_users_for_daily_reminder
DROP FUNCTION IF EXISTS public.get_users_for_daily_reminder();
CREATE OR REPLACE FUNCTION public.get_users_for_daily_reminder()
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  telegram_id TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today_uz DATE := (NOW() AT TIME ZONE 'Asia/Tashkent')::DATE;
BEGIN
  RETURN QUERY
  SELECT p.id, p.full_name, p.telegram_id
  FROM public.profiles p
  WHERE p.telegram_id IS NOT NULL
    AND p.telegram_id <> ''
    AND (p.last_claimed_date IS NULL OR p.last_claimed_date <> v_today_uz);
END;
$$;

-- 6. Revoke public/anon/authenticated access from Bot & Cron RPCs (service_role only)
REVOKE EXECUTE ON FUNCTION public.get_users_for_daily_reminder() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_users_for_daily_reminder() TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_profile_by_telegram_id(TEXT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_profile_by_telegram_id(TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_bot_stats() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_bot_stats() TO service_role;

REVOKE EXECUTE ON FUNCTION public.bot_verify_parent_phone(TEXT[], BIGINT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.bot_verify_parent_phone(TEXT[], BIGINT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.bot_get_parent_students(BIGINT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.bot_get_parent_students(BIGINT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.bot_get_student_attendance(UUID) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.bot_get_student_attendance(UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.bot_get_student_homework(UUID) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.bot_get_student_homework(UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_groups_needing_reminder() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_groups_needing_reminder() TO service_role;

-- 7. Harden Storage Bucket RLS (Admin-only INSERT/DELETE for quizzes & lesson_materials)
DROP POLICY IF EXISTS "Admins can upload quiz images" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete quiz images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload quiz images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete quiz images" ON storage.objects;
DROP POLICY IF EXISTS "Admins only upload quiz images" ON storage.objects;
DROP POLICY IF EXISTS "Admins only delete quiz images" ON storage.objects;

CREATE POLICY "Admins only upload quiz images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'quizzes' AND public.is_admin());

CREATE POLICY "Admins only delete quiz images"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'quizzes' AND public.is_admin());

DROP POLICY IF EXISTS "Authenticated users can upload lesson materials" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete lesson materials" ON storage.objects;
DROP POLICY IF EXISTS "Admins only upload lesson materials" ON storage.objects;
DROP POLICY IF EXISTS "Admins only delete lesson materials" ON storage.objects;

CREATE POLICY "Admins only upload lesson materials"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'lesson_materials' AND public.is_admin());

CREATE POLICY "Admins only delete lesson materials"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'lesson_materials' AND public.is_admin());

-- 8. Harden coin_requests INSERT policy (prevent forged status or negative amounts)
DROP POLICY IF EXISTS "Users can insert their own requests" ON public.coin_requests;
CREATE POLICY "Users can insert their own requests"
  ON public.coin_requests FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND status = 'pending'
    AND package_coins > 0
    AND package_price > 0
  );

-- 9. Performance Indexes for Hot Queries & Foreign Keys
CREATE INDEX IF NOT EXISTS idx_profiles_telegram_id ON public.profiles(telegram_id) WHERE telegram_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_rating_score ON public.profiles(rating_score DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_coins ON public.profiles(coins DESC);
CREATE INDEX IF NOT EXISTS idx_lessons_course_order ON public.lessons(course_id, order_index);
CREATE INDEX IF NOT EXISTS idx_quizzes_lesson_id ON public.quizzes(lesson_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_lesson ON public.quiz_attempts(user_id, lesson_id);
CREATE INDEX IF NOT EXISTS idx_coin_requests_user ON public.coin_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_coin_requests_status_created ON public.coin_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_students_group ON public.crm_students(group_id);
CREATE INDEX IF NOT EXISTS idx_crm_parents_phone ON public.crm_parents(phone);
CREATE INDEX IF NOT EXISTS idx_crm_parents_tg_chat ON public.crm_parents(telegram_chat_id) WHERE telegram_chat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_crm_attendance_group_date ON public.crm_attendance(group_id, lesson_date);
CREATE INDEX IF NOT EXISTS idx_crm_homework_group_date ON public.crm_homework(group_id, lesson_date);
CREATE INDEX IF NOT EXISTS idx_topic_quiz_questions_set_order ON public.topic_quiz_questions(set_id, order_index);
