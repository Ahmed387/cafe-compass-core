-- Partners page fixes found while clicking through every button (2026-11-28).
-- Safe to run more than once.
--
-- 1. The "no expenses this month" payout warning now ignores expenses still
--    waiting for approval, because the profit doesn't count them either.
-- 2. A cash repayment of a negative partner balance first closes the partner's
--    open advances (they used to stay "outstanding" after being paid back).
-- 3. A liquidated (inactive) partner can't receive new capital or loans.

-- 1. ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._payout_calc(_company uuid, _from date, _to date, _fund numeric)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _r jsonb; _first date; _gap_from date; _gap_to date; _no_exp jsonb;
BEGIN
  _r := public._payout_calc_core(_company, _from, _to, _fund);

  -- First day with any money movement.
  SELECT LEAST(
      (SELECT min(s.business_date) FROM public.shifts s WHERE s.company_id = _company),
      (SELECT min(o.business_date) FROM public.orders o WHERE o.company_id = _company),
      (SELECT min(e.expense_date) FROM public.expenses e WHERE e.company_id = _company AND e.status = 'active'),
      (SELECT min(p.purchase_date) FROM public.purchases p WHERE p.company_id = _company AND p.status <> 'cancelled'))
    INTO _first;

  -- Earliest day before the range that no active payout covers.
  IF _first IS NOT NULL AND _first < _from THEN
    SELECT min(d)::date INTO _gap_from
      FROM generate_series(_first, _from - 1, interval '1 day') d
     WHERE NOT EXISTS (
       SELECT 1 FROM public.profit_distributions pd
        WHERE pd.company_id = _company AND pd.status = 'active' AND pd.range_from IS NOT NULL
          AND d::date BETWEEN pd.range_from AND pd.range_to);
    IF _gap_from IS NOT NULL THEN
      SELECT COALESCE(min(pd.range_from) - 1, _from - 1) INTO _gap_to
        FROM public.profit_distributions pd
       WHERE pd.company_id = _company AND pd.status = 'active' AND pd.range_from > _gap_from;
      _gap_to := LEAST(_gap_to, _from - 1);
    END IF;
  END IF;

  -- Months (inside the range) with no approved expense. Expenses still waiting for
  -- approval are not in the profit, so they don't count here either.
  SELECT COALESCE(jsonb_agg(to_char(m, 'YYYY-MM') ORDER BY m), '[]'::jsonb) INTO _no_exp
    FROM generate_series(date_trunc('month', _from), date_trunc('month', _to), interval '1 month') m
   WHERE NOT EXISTS (
     SELECT 1 FROM public.expenses e
      WHERE e.company_id = _company AND e.status = 'active' AND e.approved_at IS NOT NULL
        AND e.expense_date BETWEEN GREATEST(m::date, _from)
                               AND LEAST((m + interval '1 month - 1 day')::date, _to));

  RETURN _r || jsonb_build_object(
    'checks', (_r->'checks') || jsonb_build_object('no_unpaid_gap', _gap_from IS NULL),
    'unpaid_gap', CASE WHEN _gap_from IS NULL THEN NULL
                       ELSE jsonb_build_object('from', _gap_from, 'to', _gap_to) END,
    'months_without_expenses', _no_exp);
END $function$;

REVOKE EXECUTE ON FUNCTION public._payout_calc(uuid, date, date, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._payout_calc(uuid, date, date, numeric) TO service_role;

-- 2. ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_partner_negative_balance(_partner_id uuid, _mode text, _amount numeric DEFAULT NULL::numeric)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _company uuid; _bal numeric; _amt numeric; _acc uuid; _cash uuid; _ledger uuid;
  _left numeric; _take numeric; _a public.partner_advances; _closed jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Super Admin only'; END IF;
  SELECT company_id INTO _company FROM public.partners WHERE id = _partner_id FOR UPDATE;
  IF _company IS NULL OR _company <> public.current_company_id() THEN RAISE EXCEPTION 'Partner not found'; END IF;
  _bal := public.partner_balance(_partner_id);
  IF _bal >= 0 THEN RAISE EXCEPTION 'رصيد الشريك ليس سالبًا'; END IF;
  IF _mode = 'carry' THEN
    PERFORM public.log_audit('partner.negative_carry','partners','partners',_partner_id,NULL,
      jsonb_build_object('balance',_bal),'ترحيل للخصم من الأرباح القادمة',NULL);
    RETURN jsonb_build_object('mode','carry','balance',_bal);
  ELSIF _mode = 'cash' THEN
    _amt := round(COALESCE(_amount, -_bal), 2);
    IF _amt <= 0 OR _amt > -_bal THEN RAISE EXCEPTION 'مبلغ السداد غير صالح'; END IF;
    _acc := public.default_cash_account(_company, 'cash');
    IF _acc IS NULL THEN RAISE EXCEPTION 'No cash account available'; END IF;
    _cash := public.post_cash_txn(_company, _acc, 'in', _amt, 'partner_repayment', 'cash', public.business_today(_company),
      'partner_repayment', _partner_id, 'سداد نقدي من الشريك لتسوية رصيد سالب', NULL, false);
    -- The money pays back open advances first (oldest first), so they stop showing as owed
    -- and a later payout doesn't try to recover them again.
    _left := _amt;
    FOR _a IN SELECT * FROM public.partner_advances
               WHERE partner_id = _partner_id AND status = 'active' AND deducted_amount < amount
               ORDER BY advance_date, created_at, id FOR UPDATE LOOP
      EXIT WHEN _left <= 0;
      _take := LEAST(round(_a.amount - _a.deducted_amount, 2), _left);
      UPDATE public.partner_advances SET deducted_amount = round(deducted_amount + _take, 2) WHERE id = _a.id;
      _closed := _closed || jsonb_build_array(jsonb_build_object('advance_id', _a.id, 'amount', _take));
      _left := round(_left - _take, 2);
    END LOOP;
    -- Whatever is left covers the rest of the negative ledger balance.
    IF _left > 0 THEN
      INSERT INTO public.partner_ledger_transactions(company_id, partner_id, transaction_type, amount, reference_type, reference_id, description, created_by)
      VALUES (_company, _partner_id, 'adjustment', _left, 'cash_transaction', _cash, 'سداد نقدي يدوي لرصيد سالب', public.current_profile_id())
      RETURNING id INTO _ledger;
    END IF;
    PERFORM public.log_audit('partner.negative_repay','partners','partners',_partner_id,NULL,
      jsonb_build_object('balance_before',_bal,'amount',_amt,'cash_txn',_cash,'advances_closed',_closed,'ledger_amount',_left),NULL,NULL);
    RETURN jsonb_build_object('mode','cash','amount',_amt,'ledger_id',_ledger,'advances_closed',_closed,
      'balance_after', public.partner_balance(_partner_id));
  END IF;
  RAISE EXCEPTION 'Invalid mode';
END $function$;

REVOKE EXECUTE ON FUNCTION public.settle_partner_negative_balance(uuid, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_partner_negative_balance(uuid, text, numeric) TO authenticated, service_role;

-- 3. ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_contribution_partner_active()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.partners WHERE id = NEW.partner_id AND status = 'active') THEN
    RAISE EXCEPTION 'Only an active partner can add capital or a loan';
  END IF;
  RETURN NEW;
END $function$;

REVOKE EXECUTE ON FUNCTION public.trg_contribution_partner_active() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS t_contribution_partner_active ON public.partner_capital_contributions;
CREATE TRIGGER t_contribution_partner_active
  BEFORE INSERT ON public.partner_capital_contributions
  FOR EACH ROW EXECUTE FUNCTION public.trg_contribution_partner_active();
