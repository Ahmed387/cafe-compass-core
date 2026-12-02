-- Small fixes from the 2026-12-02 user trial.

-- 1. Before reversing a payout, show which partners would end up owing money (their
--    balance goes below zero because they already withdrew that profit). The reversal is
--    run inside a sub-transaction that is always rolled back, so nothing changes here and
--    the numbers match exactly what the real reversal would do.
CREATE OR REPLACE FUNCTION public.payout_reverse_effect(_distribution_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _company uuid := public.current_company_id(); _before jsonb; _after jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only a super admin can reverse a payout'; END IF;
  SELECT COALESCE(jsonb_object_agg(p.id, public.partner_balance(p.id)), '{}'::jsonb) INTO _before
    FROM public.partners p WHERE p.company_id = _company;
  BEGIN
    PERFORM public.reverse_payout(_distribution_id, 'preview only, rolled back');
    SELECT COALESCE(jsonb_agg(jsonb_build_object('partner_id', p.id, 'name', p.name,
             'before', (_before->>p.id::text)::numeric, 'after', public.partner_balance(p.id))
             ORDER BY p.name), '[]'::jsonb)
      INTO _after
      FROM public.partners p
     WHERE p.company_id = _company AND public.partner_balance(p.id) < 0
       AND public.partner_balance(p.id) < COALESCE((_before->>p.id::text)::numeric, 0);
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '__preview_rollback__';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> '__preview_rollback__' THEN RAISE; END IF;
  END;
  RETURN jsonb_build_object('negative', _after);
END $function$;
REVOKE EXECUTE ON FUNCTION public.payout_reverse_effect(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payout_reverse_effect(uuid) TO authenticated;

-- 2. The partner withdrawal notification in Arabic (it was the only English one).
DO $patch$
DECLARE _def text; _new text;
BEGIN
  _def := pg_get_functiondef('public.request_partner_withdrawal(numeric,text,text,uuid)'::regprocedure);
  IF position('''Partner withdrawal request''' IN _def) = 0 THEN RETURN; END IF;
  _new := replace(_def, '''Partner withdrawal request''', '''طلب سحب أرباح''');
  _new := replace(_new, '_name || '' requested '' || round(_amount,2)::text',
                        '_name || '' طلب سحب '' || round(_amount,2)::text || '' ج''');
  EXECUTE _new;
END $patch$;

-- 3a. Who counts as staff for attendance and payroll: active accounts, minus owners (super
--     admins who are not managing staff) and partners who do not work in the café.
CREATE OR REPLACE FUNCTION public.payroll_staff_ids(_company uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id FROM public.user_profiles p
   WHERE p.company_id = _company AND p.is_active
     AND NOT EXISTS (SELECT 1 FROM public.partners pt WHERE pt.company_id = _company AND pt.user_id = p.id
                       AND pt.status <> 'exited' AND NOT pt.is_managing_staff)
     AND (p.is_managing_staff OR NOT EXISTS (
           SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
            WHERE ur.user_id = p.id AND r.key = 'super_admin'))
$function$;
REVOKE EXECUTE ON FUNCTION public.payroll_staff_ids(uuid) FROM PUBLIC, anon, authenticated;

-- For the attendance board (same company as the caller only).
CREATE OR REPLACE FUNCTION public.attendance_staff_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.payroll_staff_ids(public.current_company_id())
$function$;
REVOKE EXECUTE ON FUNCTION public.attendance_staff_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attendance_staff_ids() TO authenticated;

-- 3. Working a shift marks the day "present". The shift opener and everyone added to the
--    shift crew get "present" for the shift's business day, unless that day already has a
--    status (a manager's choice, e.g. half day, is never overwritten). It never blocks the
--    shift itself. Before, payroll showed "2 shifts, 0 days" until someone marked attendance.
CREATE OR REPLACE FUNCTION public._mark_present_for_shift(_company uuid, _branch uuid, _user uuid, _day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF _user IS NULL OR _day IS NULL THEN RETURN; END IF;
  -- Owners and silent partners are not staff (same rule as payroll).
  IF NOT EXISTS (SELECT 1 FROM public.payroll_staff_ids(_company) s WHERE s = _user) THEN RETURN; END IF;
  INSERT INTO public.attendance (company_id, branch_id, user_id, work_date, status, notes)
  VALUES (_company, _branch, _user, _day, 'present', 'من الوردية')
  ON CONFLICT (user_id, work_date) DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'auto attendance skipped: %', SQLERRM;
END $function$;
REVOKE EXECUTE ON FUNCTION public._mark_present_for_shift(uuid, uuid, uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_shift_marks_present()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _s public.shifts;
BEGIN
  IF TG_TABLE_NAME = 'shifts' THEN
    PERFORM public._mark_present_for_shift(NEW.company_id, NEW.branch_id, NEW.user_id,
      COALESCE(NEW.business_date, public.business_today(NEW.company_id)));
  ELSE
    SELECT * INTO _s FROM public.shifts WHERE id = NEW.shift_id;
    IF _s.id IS NOT NULL THEN
      PERFORM public._mark_present_for_shift(_s.company_id, _s.branch_id, NEW.staff_id,
        COALESCE(_s.business_date, public.business_today(_s.company_id)));
    END IF;
  END IF;
  RETURN NEW;
END $function$;
REVOKE EXECUTE ON FUNCTION public.trg_shift_marks_present() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS shift_marks_present ON public.shifts;
CREATE TRIGGER shift_marks_present AFTER INSERT ON public.shifts
  FOR EACH ROW EXECUTE FUNCTION public.trg_shift_marks_present();
DROP TRIGGER IF EXISTS shift_staff_marks_present ON public.shift_staff;
CREATE TRIGGER shift_staff_marks_present AFTER INSERT ON public.shift_staff
  FOR EACH ROW EXECUTE FUNCTION public.trg_shift_marks_present();

-- 4. Warn before cash leaves a cash box that doesn't hold it. Answers only yes or no, so
--    staff who can buy or give advances don't see the cash box balance itself.
CREATE OR REPLACE FUNCTION public.cash_box_covers(_amount numeric, _method text DEFAULT 'cash')
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _company uuid := public.current_company_id(); _acc uuid;
BEGIN
  IF _company IS NULL THEN RETURN true; END IF;
  _acc := public.default_cash_account(_company, COALESCE(_method, 'cash'));
  IF _acc IS NULL THEN RETURN true; END IF;
  RETURN public.cash_balance(_acc) >= COALESCE(_amount, 0);
END $function$;
REVOKE EXECUTE ON FUNCTION public.cash_box_covers(numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cash_box_covers(numeric, text) TO authenticated;
