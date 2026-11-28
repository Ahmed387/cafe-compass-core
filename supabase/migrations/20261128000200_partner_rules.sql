-- Partner page fixes (review of 2026-11-28).
--
-- 1. A payout can't skip unpaid days. Every day since the café started (or since the
--    last payout) has to be inside some payout, so a losing month can't be left out
--    and its loss always comes off the next profit.
-- 2. The payout screen lists months in the range that have no expenses recorded
--    (rent, electricity...), so profit isn't overstated by accident. Warning only.
-- 3. Changing one partner's share keeps the total at 100%: the other partners move
--    up or down in proportion. An empty share puts everyone back on capital shares.
-- 4. A withdrawal request can't be approved twice, and two requests of the same
--    partner can't both pass the balance check at the same moment.

-- 1 + 2. ------------------------------------------------------------------------
-- The existing calculation stays as is (renamed); the new _payout_calc adds the
-- two new facts on top. execute_payout already refuses any failed check.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = '_payout_calc_core'
                   AND pronamespace = 'public'::regnamespace) THEN
    ALTER FUNCTION public._payout_calc(uuid, date, date, numeric) RENAME TO _payout_calc_core;
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public._payout_calc_core(uuid, date, date, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._payout_calc_core(uuid, date, date, numeric) TO service_role;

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

  -- Months (inside the range) with no expense recorded at all.
  SELECT COALESCE(jsonb_agg(to_char(m, 'YYYY-MM') ORDER BY m), '[]'::jsonb) INTO _no_exp
    FROM generate_series(date_trunc('month', _from), date_trunc('month', _to), interval '1 month') m
   WHERE NOT EXISTS (
     SELECT 1 FROM public.expenses e
      WHERE e.company_id = _company AND e.status = 'active'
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

-- 3. ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.update_partner_details(uuid, text, numeric);

CREATE OR REPLACE FUNCTION public.update_partner_details(
  _partner_id uuid, _name text, _profit_share_percentage numeric DEFAULT NULL::numeric,
  _reset_to_capital boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _old public.partners; _profile uuid := public.current_profile_id();
  _company uuid := public.current_company_id(); _v numeric; _others numeric; _largest uuid;
  _before jsonb; _after jsonb;
BEGIN
  IF _profile IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the Super Admin can edit partners'; END IF;
  SELECT * INTO _old FROM public.partners WHERE id = _partner_id AND company_id = _company FOR UPDATE;
  IF _old.id IS NULL THEN RAISE EXCEPTION 'Partner not found'; END IF;
  IF NULLIF(btrim(COALESCE(_name, '')), '') IS NULL THEN RAISE EXCEPTION 'Partner name is required'; END IF;
  IF _profit_share_percentage IS NOT NULL AND (_profit_share_percentage < 0 OR _profit_share_percentage > 100) THEN
    RAISE EXCEPTION 'Profit share must be between 0 and 100';
  END IF;

  PERFORM 1 FROM public.partners WHERE company_id = _company AND status = 'active' FOR UPDATE;
  SELECT COALESCE(jsonb_object_agg(id, profit_share_percentage), '{}'::jsonb) INTO _before
    FROM public.partners WHERE company_id = _company AND status = 'active';

  UPDATE public.partners SET name = btrim(_name), updated_at = now() WHERE id = _partner_id;

  IF _reset_to_capital THEN
    IF NOT EXISTS (SELECT 1 FROM public._capital_shares(_company, public.business_today(_company))) THEN
      RAISE EXCEPTION 'مفيش رأس مال متسجل للشركاء، اكتب النسبة بنفسك / No partner capital is recorded; type the share instead';
    END IF;
    -- Everyone back on capital shares. One statement, so one share snapshot.
    UPDATE public.partners p SET profit_share_percentage = COALESCE(cs.pct, 0), updated_at = now()
      FROM public.partners p2
      LEFT JOIN public._capital_shares(_company, public.business_today(_company)) cs ON cs.partner_id = p2.id
     WHERE p.id = p2.id AND p2.company_id = _company AND p2.status = 'active'
       AND p.profit_share_percentage IS DISTINCT FROM COALESCE(cs.pct, 0);
  ELSIF _profit_share_percentage IS NOT NULL
        AND round(_profit_share_percentage, 4) IS DISTINCT FROM round(COALESCE(_old.profit_share_percentage, 0), 4) THEN
    IF _old.status <> 'active' THEN RAISE EXCEPTION 'Only an active partner can have a share'; END IF;
    _v := round(_profit_share_percentage, 4);
    SELECT COALESCE(SUM(COALESCE(profit_share_percentage, 0)), 0) INTO _others
      FROM public.partners WHERE company_id = _company AND status = 'active' AND id <> _partner_id;
    IF _others <= 0 AND _v < 100 THEN
      RAISE EXCEPTION 'لا يوجد شركاء آخرين ياخدوا باقي النسبة / No other partner holds a share to take the rest';
    END IF;
    SELECT id INTO _largest FROM public.partners
     WHERE company_id = _company AND status = 'active' AND id <> _partner_id
     ORDER BY COALESCE(profit_share_percentage, 0) DESC, id LIMIT 1;

    -- The others keep their proportions to each other and the total stays 100.
    -- Rounding leftovers go to the largest other partner. One statement, so one share snapshot.
    WITH base AS (
      SELECT p.id, CASE WHEN p.id = _partner_id THEN _v
                        WHEN _others <= 0 THEN 0
                        ELSE round(COALESCE(p.profit_share_percentage, 0) * (100 - _v) / _others, 4) END AS np
        FROM public.partners p WHERE p.company_id = _company AND p.status = 'active'
    ), fixed AS (
      SELECT b.id, b.np + CASE WHEN b.id = _largest AND _others > 0 THEN 100 - SUM(b.np) OVER () ELSE 0 END AS np
        FROM base b
    )
    UPDATE public.partners p SET profit_share_percentage = f.np, updated_at = now()
      FROM fixed f
     WHERE p.id = f.id AND p.profit_share_percentage IS DISTINCT FROM f.np;
  END IF;

  SELECT COALESCE(jsonb_object_agg(id, profit_share_percentage), '{}'::jsonb) INTO _after
    FROM public.partners WHERE company_id = _company AND status = 'active';
  PERFORM public.log_audit('partner.update', 'partners', 'partners', _partner_id,
    jsonb_build_object('name', _old.name, 'shares', _before),
    jsonb_build_object('name', btrim(_name), 'shares', _after, 'reset_to_capital', _reset_to_capital), NULL, NULL);
END $function$;

REVOKE EXECUTE ON FUNCTION public.update_partner_details(uuid, text, numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_partner_details(uuid, text, numeric, boolean) TO authenticated, service_role;

-- 4. ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.review_partner_withdrawal(_request_id uuid, _approve boolean, _note text DEFAULT NULL::text, _account_id uuid DEFAULT NULL::uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _profile uuid := public.current_profile_id(); _r public.partner_withdrawal_requests;
  _acc uuid; _cash uuid; _txn uuid; _currency text; _balance numeric;
BEGIN
  IF _profile IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_permission('partners.manage_withdrawals') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  -- Lock the request, so a second click waits and then sees it is already reviewed.
  SELECT * INTO _r FROM public.partner_withdrawal_requests
   WHERE id = _request_id AND company_id = public.current_company_id() FOR UPDATE;
  IF _r.id IS NULL THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF _r.status <> 'pending' THEN RAISE EXCEPTION 'This request was already reviewed'; END IF;

  IF NOT _approve THEN
    UPDATE public.partner_withdrawal_requests
       SET status = 'rejected', reviewed_by = _profile, reviewed_at = now(), review_note = NULLIF(_note,'')
     WHERE id = _request_id;
    PERFORM public.log_audit('partner.withdrawal_reject','partners','partner_withdrawal_requests',_request_id,NULL,
      jsonb_build_object('amount',_r.amount),_note,NULL);
    RETURN _request_id;
  END IF;

  -- Lock the partner, so two requests of the same partner are checked one after the other.
  PERFORM 1 FROM public.partners WHERE id = _r.partner_id FOR UPDATE;
  _balance := public.partner_balance(_r.partner_id);
  IF round(_r.amount,2) > _balance THEN
    RAISE EXCEPTION 'Partner balance is not enough (%)', _balance;
  END IF;

  SELECT currency INTO _currency FROM public.companies WHERE id = _r.company_id;
  _acc := COALESCE(_account_id, public.default_cash_account(_r.company_id, _r.method));
  IF _acc IS NULL THEN RAISE EXCEPTION 'No cash account available'; END IF;

  _cash := public.post_cash_txn(_r.company_id, _acc, 'out', _r.amount, 'partner_withdrawal', _r.method,
    public.business_today(), 'partner_withdrawal', _request_id, 'Partner withdrawal');

  INSERT INTO public.partner_ledger_transactions (company_id, partner_id, transaction_type, amount, currency,
    reference_type, reference_id, description, transaction_date, status, created_by)
  VALUES (_r.company_id, _r.partner_id, 'withdrawal', _r.amount, COALESCE(_currency,'EGP'),
    'partner_withdrawal', _request_id, COALESCE(NULLIF(_note,''),'Approved withdrawal'), public.business_today(), 'active', _profile)
  RETURNING id INTO _txn;

  UPDATE public.partner_withdrawal_requests
     SET status = 'approved', reviewed_by = _profile, reviewed_at = now(), review_note = NULLIF(_note,''),
         cash_transaction_id = _cash, ledger_transaction_id = _txn
   WHERE id = _request_id;

  PERFORM public.log_audit('partner.withdrawal_approve','partners','partner_withdrawal_requests',_request_id,NULL,
    jsonb_build_object('amount',_r.amount,'method',_r.method),_note,NULL);
  RETURN _request_id;
END $function$;
