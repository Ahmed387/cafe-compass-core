-- Paused partners: the owner decides where their share goes (2026-11-28).
-- Ahmed's rule: when a partner's dividends are paused, the Super Admin chooses per partner:
--   'redistribute' (default) - the paused share is split automatically over the other partners
--                              by their shares;
--   'accrue'                 - it is recorded in the paused partner's balance as usual, but nothing
--                              can be cashed out (dividend payout or withdrawal) until resumed.
-- Before this, a paused partner's share silently stayed with the café.
-- Safe to run more than once.

ALTER TABLE public.partners ADD COLUMN IF NOT EXISTS paused_share_mode text NOT NULL DEFAULT 'redistribute';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'partners_paused_share_mode_chk') THEN
    ALTER TABLE public.partners ADD CONSTRAINT partners_paused_share_mode_chk
      CHECK (paused_share_mode IN ('redistribute', 'accrue'));
  END IF;
END $$;

-- 1. Payout math ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._payout_calc_core(_company uuid, _from date, _to date, _fund numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _pnl jsonb; _net numeric; _mgmt_total numeric; _mgmt_recorded numeric; _mgmt_due numeric;
  _after_mgmt numeric; _cfg jsonb; _rtype text; _rval numeric; _reserve numeric; _available numeric;
  _fund_r numeric := round(GREATEST(COALESCE(_fund, 0), 0), 2); _pool numeric; _share_total numeric := 100;
  _active_total numeric; _lines jsonb := '[]'::jsonb; _allocated numeric := 0; _r record; _amt numeric;
  _tab numeric; _adv numeric; _tab_d numeric; _adv_d numeric; _largest uuid; _overlap jsonb; _open_shifts int; _open_orders int; _sus jsonb; _today date;
  _to_end timestamptz;
  _starts date[]; _i int; _s0 date; _s1 date; _seg_net numeric; _seg_shares jsonb; _seg_total numeric;
  _segments jsonb := '[]'::jsonb; _wsum numeric := 0; _blend jsonb; _shares_ok boolean := true;
  _l record; _left numeric; _take numeric; _loans jsonb := '[]'::jsonb; _loan_repay numeric := 0; _after_loans numeric;
BEGIN
  _today := public.business_today(_company);
  _pnl := public._range_pnl(_company, _from, _to);
  _net := (_pnl->>'net_profit')::numeric;
  _to_end := public.business_day_start(_to + 1, _company);

  SELECT COALESCE(SUM(m.amount), 0) INTO _mgmt_total FROM public._management_salary(_company, _from, _to, _pnl) m;
  _mgmt_recorded := (_pnl->>'management_salary_recorded')::numeric;
  _mgmt_due := GREATEST(round(_mgmt_total - _mgmt_recorded, 2), 0);
  _after_mgmt := round(_net - _mgmt_due, 2);

  _cfg := public.operating_reserve_settings();
  _rtype := COALESCE(_cfg->>'operating_reserve_type', 'percent');
  _rval := GREATEST(COALESCE((_cfg->>'operating_reserve_value')::numeric, 0), 0);
  _reserve := CASE WHEN _after_mgmt <= 0 THEN 0
                   WHEN _rtype = 'amount' THEN LEAST(_rval, _after_mgmt)
                   ELSE round(_after_mgmt * LEAST(_rval, 100) / 100.0, 2) END;
  _available := GREATEST(round(_after_mgmt - _reserve, 2), 0);

  -- Partner loans come back first, oldest first, from the available profit.
  _left := _available;
  FOR _l IN
    SELECT c.id, c.partner_id, p.name, c.contribution_date, round(c.amount - c.repaid_amount, 2) AS open
      FROM public.partner_capital_contributions c JOIN public.partners p ON p.id = c.partner_id
     WHERE c.company_id = _company AND c.kind = 'loan' AND c.status = 'active'
       AND c.contribution_date <= _to AND c.amount > c.repaid_amount
     ORDER BY c.contribution_date, c.created_at, c.id
  LOOP
    _take := LEAST(_l.open, GREATEST(_left, 0));
    _loans := _loans || jsonb_build_array(jsonb_build_object(
      'contribution_id', _l.id, 'partner_id', _l.partner_id, 'name', _l.name, 'date', _l.contribution_date,
      'open', _l.open, 'repay', _take, 'carried', round(_l.open - _take, 2)));
    _left := round(_left - _take, 2);
    _loan_repay := _loan_repay + _take;
  END LOOP;
  _after_loans := round(_available - _loan_repay, 2);
  _pool := round(_after_loans - _fund_r, 2);

  -- Share periods: shares can change inside the range (capital counts from the
  -- 1st of the next month; manual edits from their day). Each period's profit
  -- is shared with that period's shares; partners get the blend.
  _starts := ARRAY(
    SELECT DISTINCT x.d FROM (
      SELECT _from AS d
      UNION SELECT s.effective_from FROM public.partner_share_snapshots s
       WHERE s.company_id = _company AND s.effective_from > _from AND s.effective_from <= _to
      UNION SELECT c.effective_from FROM public.partner_capital_contributions c
       WHERE c.company_id = _company AND c.kind = 'capital' AND c.status = 'active'
         AND c.effective_from > _from AND c.effective_from <= _to
    ) x ORDER BY x.d);

  FOR _i IN 1 .. array_length(_starts, 1) LOOP
    _s0 := _starts[_i];
    _s1 := COALESCE(_starts[_i + 1] - 1, _to);
    _seg_net := CASE WHEN array_length(_starts, 1) = 1 THEN _net
                     ELSE (public._range_pnl(_company, _s0, _s1)->>'net_profit')::numeric END;
    SELECT COALESCE(jsonb_object_agg(sh.partner_id, sh.pct), '{}'::jsonb), COALESCE(SUM(sh.pct), 0)
      INTO _seg_shares, _seg_total
      FROM public._partner_shares_at(_company, _s0) sh
      JOIN public.partners p ON p.id = sh.partner_id AND p.status = 'active'
     WHERE sh.pct > 0;
    IF round(_seg_total, 4) <> 100 THEN _shares_ok := false; _share_total := round(_seg_total, 4); END IF;
    _segments := _segments || jsonb_build_array(jsonb_build_object(
      'from', _s0, 'to', _s1, 'net_profit', round(_seg_net, 2), 'shares', _seg_shares));
    _wsum := _wsum + _seg_net;
  END LOOP;

  -- Each partner gets what their shares earned in every period, losses included:
  -- weight = the period's net profit (signed). A partner whose periods net to a
  -- loss gets nothing, and the rest is split among partners who earned a profit.
  -- With no profit in the range at all, the last period's shares are shown.
  SELECT COALESCE(jsonb_object_agg(z.pid, round(z.s * 100 / z.tot, 4)), '{}'::jsonb) INTO _blend
    FROM (
      SELECT y.pid, y.s, SUM(y.s) OVER () AS tot
        FROM (
          SELECT e.key AS pid, SUM(q.w * e.value::numeric) AS s
            FROM (SELECT x.shares,
                         CASE WHEN _wsum > 0 THEN x.net_profit WHEN x."to" = _to THEN 1 ELSE 0 END AS w
                    FROM jsonb_to_recordset(_segments) AS x("from" date, "to" date, net_profit numeric, shares jsonb)) q,
                 jsonb_each_text(q.shares) e
           GROUP BY e.key
        ) y
       WHERE y.s > 0
    ) z;

  -- Paused partners: the Super Admin picks, per partner, what happens to their share.
  --   'redistribute' (default): it goes to the other partners in proportion to their shares.
  --   'accrue': it is still credited to the paused partner, but can't be cashed out until resumed.
  SELECT COALESCE(SUM(b.value::numeric) FILTER (
           WHERE NOT (p.dividends_paused AND COALESCE(p.paused_share_mode, 'redistribute') = 'redistribute')), 0)
    INTO _active_total
    FROM jsonb_each_text(_blend) b JOIN public.partners p ON p.id = b.key::uuid
   WHERE p.status = 'active';

  -- The largest receiving partner takes the rounding leftover, so the pool is shared out to the piaster.
  IF _active_total > 0 THEN
    SELECT b.key::uuid INTO _largest FROM jsonb_each_text(_blend) b JOIN public.partners p ON p.id = b.key::uuid
     WHERE p.status = 'active'
       AND NOT (p.dividends_paused AND COALESCE(p.paused_share_mode, 'redistribute') = 'redistribute')
     ORDER BY b.value::numeric DESC, b.key LIMIT 1;
  END IF;

  FOR _r IN
    SELECT b.key::uuid AS partner_id, p.name, b.value::numeric AS share_pct, p.dividends_paused AS paused,
           CASE WHEN p.dividends_paused THEN COALESCE(p.paused_share_mode, 'redistribute') END AS paused_mode,
           CASE WHEN p.dividends_paused AND COALESCE(p.paused_share_mode, 'redistribute') = 'redistribute' THEN 0
                WHEN _active_total > 0 THEN round(b.value::numeric * 100 / _active_total, 4)
                ELSE 0 END AS pct
      FROM jsonb_each_text(_blend) b JOIN public.partners p ON p.id = b.key::uuid
     WHERE p.status = 'active'
     ORDER BY (b.key::uuid = _largest) NULLS FIRST, b.key::uuid
  LOOP
    _amt := CASE WHEN _r.pct <= 0 OR _pool <= 0 THEN 0
                 WHEN _r.partner_id = _largest THEN round(_pool - _allocated, 2)
                 ELSE round(_pool * _r.pct / 100.0, 2) END;
    _allocated := _allocated + _amt;
    SELECT COALESCE(SUM(t.total_amount - t.settled_amount), 0) INTO _tab
      FROM public.partner_tab_orders t
     WHERE t.partner_id = _r.partner_id AND NOT t.is_settled AND t.created_at < _to_end;
    -- Partner advances (سلف) taken up to the end of the range.
    SELECT COALESCE(SUM(a.amount - a.deducted_amount), 0) INTO _adv
      FROM public.partner_advances a
     WHERE a.partner_id = _r.partner_id AND a.status = 'active' AND a.deducted_amount < a.amount AND a.advance_date <= _to;
    -- Order: tabs first, then advances; each only up to what the dividend covers.
    _tab_d := LEAST(round(_tab, 2), _amt);
    _adv_d := LEAST(round(_adv, 2), _amt - _tab_d);
    _lines := _lines || jsonb_build_array(jsonb_build_object(
      'partner_id', _r.partner_id, 'name', _r.name, 'pct', _r.pct, 'share_pct', _r.share_pct, 'paused', _r.paused, 'paused_mode', _r.paused_mode,
      'amount', _amt, 'tab_open', round(_tab, 2), 'tab_deduct', _tab_d,
      'advance_open', round(_adv, 2), 'advance_deduct', _adv_d,
      'cash_due', round(_amt - _tab_d - _adv_d, 2),
      'tab_carried', round(_tab - _tab_d, 2),
      'advance_carried', round(_adv - _adv_d, 2)));
  END LOOP;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', d.id, 'from', d.range_from, 'to', d.range_to)), '[]'::jsonb)
    INTO _overlap
    FROM public.profit_distributions d
   WHERE d.company_id = _company AND d.status = 'active' AND d.range_from IS NOT NULL
     AND d.range_from <= _to AND d.range_to >= _from;

  SELECT count(*) INTO _open_shifts FROM public.shifts s
   WHERE s.company_id = _company AND s.status = 'open' AND s.business_date <= _to;
  SELECT count(*) INTO _open_orders FROM public.orders o
   WHERE o.company_id = _company AND o.status = 'open'
     AND o.business_date BETWEEN _from AND _to;

  _sus := public.financial_self_sustainability();

  RETURN jsonb_build_object(
    'from', _from, 'to', _to, 'pnl', _pnl,
    'net_profit', round(_net, 2),
    'management_salary_total', round(_mgmt_total, 2),
    'management_salary_recorded', round(_mgmt_recorded, 2),
    'management_salary_due', _mgmt_due,
    'net_after_management', _after_mgmt,
    'reserve_type', _rtype, 'reserve_value', _rval, 'reserve_amount', round(_reserve, 2),
    'available_before_loans', _available,
    'loan_repayment', round(_loan_repay, 2),
    'loans', _loans,
    'available_before_fund', _after_loans,
    'development_fund', _fund_r,
    'partner_pool', GREATEST(_pool, 0),
    'retained_paused', round(GREATEST(_pool, 0) - _allocated, 2),
    'lines', _lines,
    'segments', _segments,
    'sustainability', _sus,
    'checks', jsonb_build_object(
      'range_valid', _to >= _from AND _to <= _today,
      'no_overlap', jsonb_array_length(_overlap) = 0,
      'no_open_shifts', _open_shifts = 0,
      'no_open_orders', _open_orders = 0,
      'net_positive', _available > 0,
      'fund_within_limit', _fund_r <= _after_loans,
      'partner_pool_positive', _pool > 0 OR (_loan_repay > 0 AND _pool >= 0),
      'shares_total_100', _shares_ok,
      'payroll_recorded', (public._payroll_missing(_company, _from, _to)->>'count')::int = 0),
    'payroll_missing', public._payroll_missing(_company, _from, _to),
    'overlaps', _overlap, 'open_shifts', _open_shifts, 'open_orders', _open_orders,
    'share_total', _share_total);
END $function$;

REVOKE EXECUTE ON FUNCTION public._payout_calc_core(uuid, date, date, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._payout_calc_core(uuid, date, date, numeric) TO service_role;

-- 2. Pause / resume with the owner's choice -------------------------------------
DROP FUNCTION IF EXISTS public.set_partner_dividends_paused(uuid, boolean);
CREATE OR REPLACE FUNCTION public.set_partner_dividends_paused(_partner_id uuid, _paused boolean,
  _share_mode text DEFAULT 'redistribute')
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  _share_mode := COALESCE(NULLIF(_share_mode, ''), 'redistribute');
  IF _share_mode NOT IN ('redistribute', 'accrue') THEN RAISE EXCEPTION 'Invalid paused share mode'; END IF;
  UPDATE public.partners
     SET dividends_paused = _paused,
         paused_share_mode = CASE WHEN _paused THEN _share_mode ELSE paused_share_mode END,
         updated_at = now()
   WHERE id = _partner_id AND company_id = public.current_company_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Partner not found'; END IF;
  PERFORM public.log_audit('partner.dividends_paused', 'partners', 'partners', _partner_id, NULL,
    jsonb_build_object('paused', _paused, 'share_mode', CASE WHEN _paused THEN _share_mode END), NULL, NULL);
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_partner_dividends_paused(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_partner_dividends_paused(uuid, boolean, text) TO authenticated, service_role;

-- 3. 'accrue' keeps the money in the balance: no cash-out while paused ----------
CREATE OR REPLACE FUNCTION public.trg_partner_cashout_not_paused()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  -- Only cash leaving to the partner is blocked; liquidation settles everything and stays allowed.
  IF TG_TABLE_NAME = 'partner_ledger_transactions' THEN
    IF NEW.transaction_type <> 'withdrawal'
       OR COALESCE(NEW.reference_type, '') IN ('partner_liquidation', 'partner_capital_return') THEN
      RETURN NEW;
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.partners
              WHERE id = NEW.partner_id AND dividends_paused AND paused_share_mode = 'accrue') THEN
    RAISE EXCEPTION 'Partner dividends are paused; resume them before paying out';
  END IF;
  RETURN NEW;
END $function$;
REVOKE EXECUTE ON FUNCTION public.trg_partner_cashout_not_paused() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS t_dividend_payout_not_paused ON public.partner_dividend_payouts;
CREATE TRIGGER t_dividend_payout_not_paused BEFORE INSERT ON public.partner_dividend_payouts
  FOR EACH ROW EXECUTE FUNCTION public.trg_partner_cashout_not_paused();
DROP TRIGGER IF EXISTS t_withdrawal_request_not_paused ON public.partner_withdrawal_requests;
CREATE TRIGGER t_withdrawal_request_not_paused BEFORE INSERT ON public.partner_withdrawal_requests
  FOR EACH ROW EXECUTE FUNCTION public.trg_partner_cashout_not_paused();
DROP TRIGGER IF EXISTS t_withdrawal_ledger_not_paused ON public.partner_ledger_transactions;
CREATE TRIGGER t_withdrawal_ledger_not_paused BEFORE INSERT ON public.partner_ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.trg_partner_cashout_not_paused();
