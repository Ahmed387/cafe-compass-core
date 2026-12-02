-- 2026-12-02 (trial round 2): an employee advance (سلفة) is cash handed out, but it never
-- left the treasury in the books. Payday then paid only the net salary (salary minus the
-- advance), so the advance amount was never recorded as cash out and the treasury showed
-- more money than was really there. Now: recording an advance takes it out of the treasury,
-- cancelling it puts it back, and changing its amount moves the difference.
-- Advances recorded before this fix are not touched.

CREATE OR REPLACE FUNCTION public._advance_cash(_company uuid, _direction text, _amount numeric, _day date,
  _advance_id uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _acc uuid;
BEGIN
  IF COALESCE(_amount, 0) <= 0 THEN RETURN; END IF;
  _acc := public.default_cash_account(_company, 'cash');
  IF _acc IS NULL THEN RETURN; END IF;
  PERFORM public.post_cash_txn(_company, _acc, _direction, round(_amount, 2), 'salary_advance', 'cash',
    COALESCE(_day, public.business_today(_company)), 'employee_advance', _advance_id, _note, NULL, false);
END $function$;
REVOKE EXECUTE ON FUNCTION public._advance_cash(uuid, text, numeric, date, uuid, text) FROM PUBLIC, anon, authenticated;

-- Only advances recorded from now on have a treasury line; older ones stay as they were.
CREATE OR REPLACE FUNCTION public._advance_has_cash(_advance_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.cash_transactions
                  WHERE reference_type = 'employee_advance' AND reference_id = _advance_id)
$function$;
REVOKE EXECUTE ON FUNCTION public._advance_has_cash(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_advance(_user_id uuid, _amount numeric, _advance_date date DEFAULT NULL::date, _reason text DEFAULT NULL::text, _deduct_month date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_company uuid := public.current_company_id(); v_actor uuid := public.current_profile_id(); v_id uuid;
  v_day date; v_from date; v_name text;
BEGIN
  IF NOT (public.has_permission('payroll.manage') OR public.is_super_admin()) THEN RAISE EXCEPTION 'not authorized'; END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'amount must be greater than zero'; END IF;
  SELECT COALESCE(NULLIF(display_name, ''), first_name) INTO v_name
    FROM public.user_profiles WHERE id = _user_id AND company_id = v_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'employee not found'; END IF;
  v_day := COALESCE(_advance_date, public.business_today(v_company));
  -- Deduction starts with the chosen payroll month (never before the advance month).
  v_from := GREATEST(date_trunc('month', COALESCE(_deduct_month, v_day))::date, date_trunc('month', v_day)::date);
  INSERT INTO public.employee_advances (company_id, user_id, amount, advance_date, deduct_from, reason, created_by)
  VALUES (v_company, _user_id, round(_amount, 2), v_day, v_from, NULLIF(btrim(COALESCE(_reason, '')), ''), v_actor)
  RETURNING id INTO v_id;
  PERFORM public._advance_cash(v_company, 'out', _amount, v_day, v_id, 'سلفة ' || COALESCE(v_name, ''));
  PERFORM public.log_audit('payroll.advance_create', 'payroll', 'employee_advances', v_id, NULL,
    jsonb_build_object('user_id', _user_id, 'amount', round(_amount, 2), 'deduct_from', v_from), _reason, NULL);
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.cancel_advance(_advance_id uuid, _reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_row public.employee_advances;
BEGIN
  IF NOT (public.has_permission('payroll.manage') OR public.is_super_admin()) THEN RAISE EXCEPTION 'not authorized'; END IF;
  SELECT * INTO v_row FROM public.employee_advances
   WHERE id = _advance_id AND company_id = public.current_company_id() FOR UPDATE;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'advance not found'; END IF;
  IF v_row.status <> 'active' THEN RAISE EXCEPTION 'advance already settled or cancelled'; END IF;
  IF COALESCE(v_row.deducted_amount, 0) > 0 THEN RAISE EXCEPTION 'advance already deducted from payroll'; END IF;
  UPDATE public.employee_advances SET status = 'cancelled', updated_at = now() WHERE id = _advance_id;
  IF public._advance_has_cash(_advance_id) THEN
    PERFORM public._advance_cash(v_row.company_id, 'in', v_row.amount, public.business_today(v_row.company_id),
      _advance_id, 'إلغاء سلفة (الفلوس رجعت)');
  END IF;
  PERFORM public.log_audit('payroll.advance_cancel', 'payroll', 'employee_advances', _advance_id, to_jsonb(v_row), NULL, _reason);
  RETURN _advance_id;
END $function$;

CREATE OR REPLACE FUNCTION public.update_employee_advance(_advance_id uuid, _amount numeric, _deduct_month date, _reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_row public.employee_advances; v_from date; v_diff numeric;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the Super Admin can edit an advance'; END IF;
  SELECT * INTO v_row FROM public.employee_advances
   WHERE id = _advance_id AND company_id = public.current_company_id() FOR UPDATE;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'advance not found'; END IF;
  IF v_row.status <> 'active' THEN RAISE EXCEPTION 'advance already settled or cancelled'; END IF;
  IF v_row.deducted_amount >= v_row.amount THEN RAISE EXCEPTION 'This advance was already fully deducted in payroll'; END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'amount must be greater than zero'; END IF;
  IF round(_amount, 2) < v_row.deducted_amount THEN
    RAISE EXCEPTION 'Amount cannot be less than what was already deducted (%)', v_row.deducted_amount;
  END IF;
  v_from := GREATEST(date_trunc('month', COALESCE(_deduct_month, v_row.deduct_from, v_row.advance_date))::date,
                     date_trunc('month', v_row.advance_date)::date);
  UPDATE public.employee_advances
     SET amount = round(_amount, 2), deduct_from = v_from,
         reason = COALESCE(NULLIF(btrim(COALESCE(_reason, '')), ''), reason),
         settled_payment_id = CASE WHEN round(_amount, 2) <= deducted_amount THEN settled_payment_id ELSE NULL END,
         settled_at = CASE WHEN round(_amount, 2) <= deducted_amount THEN settled_at ELSE NULL END,
         updated_at = now()
   WHERE id = v_row.id;
  v_diff := round(_amount, 2) - v_row.amount;
  IF v_diff <> 0 AND public._advance_has_cash(v_row.id) THEN
    PERFORM public._advance_cash(v_row.company_id, CASE WHEN v_diff > 0 THEN 'out' ELSE 'in' END, abs(v_diff),
      public.business_today(v_row.company_id), v_row.id, 'تعديل مبلغ سلفة');
  END IF;
  PERFORM public.log_audit('payroll.advance_update', 'payroll', 'employee_advances', v_row.id,
    jsonb_build_object('amount', v_row.amount, 'deduct_from', v_row.deduct_from, 'reason', v_row.reason),
    jsonb_build_object('amount', round(_amount, 2), 'deduct_from', v_from, 'reason', _reason), _reason, NULL);
  RETURN v_row.id;
END $function$;
