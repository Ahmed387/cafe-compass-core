-- Phase 2 money rules (audit of 2026-11-28).
--
-- 1. Profit payout: a period that lost money now counts against the partners who
--    owned it. Before, loss periods weighed zero, so a partner could share in a later
--    profit without carrying the earlier loss.
-- 2. Expenses and purchases can't be dated inside a month whose profit was already
--    paid out; expenses and attendance can't be dated in the future.
-- 3. POS: a manual discount above the cap needs a manager, a discount needs a reason,
--    and a repeated "pay" for the same cart returns the first order instead of a copy.

-- 1. ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._payout_calc(_company uuid, _from date, _to date, _fund numeric)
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

  SELECT COALESCE(SUM(b.value::numeric) FILTER (WHERE NOT p.dividends_paused), 0) INTO _active_total
    FROM jsonb_each_text(_blend) b JOIN public.partners p ON p.id = b.key::uuid;

  -- Paused partners keep their share in the café (no line, nothing is redistributed).
  IF abs(_active_total - 100) < 0.01 THEN
    SELECT b.key::uuid INTO _largest FROM jsonb_each_text(_blend) b
     ORDER BY b.value::numeric DESC, b.key LIMIT 1;
  END IF;

  FOR _r IN
    SELECT b.key::uuid AS partner_id, p.name, b.value::numeric AS pct, p.dividends_paused AS paused
      FROM jsonb_each_text(_blend) b JOIN public.partners p ON p.id = b.key::uuid
     WHERE p.status = 'active'
     ORDER BY (b.key::uuid = _largest) NULLS FIRST, b.key::uuid
  LOOP
    _amt := CASE WHEN _r.paused OR _pool <= 0 THEN 0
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
      'partner_id', _r.partner_id, 'name', _r.name, 'pct', _r.pct, 'paused', _r.paused,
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

-- 2. ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_finance_row_date()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _d date;
  _old_d date;
  _amount_changed boolean := false;
  _today date;
BEGIN
  IF TG_TABLE_NAME = 'expenses' THEN
    _d := NEW.expense_date;
    IF TG_OP = 'UPDATE' THEN
      _old_d := OLD.expense_date;
      _amount_changed := NEW.amount IS DISTINCT FROM OLD.amount;
    END IF;
  ELSIF TG_TABLE_NAME = 'purchases' THEN
    _d := NEW.purchase_date;
    IF TG_OP = 'UPDATE' THEN
      _old_d := OLD.purchase_date;
      _amount_changed := NEW.subtotal IS DISTINCT FROM OLD.subtotal
                      OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount;
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  -- Only new rows, a new date or a new amount are checked; status changes pass.
  IF TG_OP = 'UPDATE' AND _d IS NOT DISTINCT FROM _old_d AND NOT _amount_changed THEN
    RETURN NEW;
  END IF;
  IF _d IS NULL THEN RETURN NEW; END IF;

  _today := public.business_today(NEW.company_id);
  IF TG_TABLE_NAME = 'expenses' AND _d > _today THEN
    RAISE EXCEPTION 'مينفعش تسجل مصروف بتاريخ في المستقبل / An expense can''t be dated in the future';
  END IF;
  IF public._month_paid_out(NEW.company_id, _d, _d)
     OR (_old_d IS NOT NULL AND _old_d <> _d AND public._month_paid_out(NEW.company_id, _old_d, _old_d)) THEN
    RAISE EXCEPTION 'أرباح الفترة دي اتوزعت خلاص، سجّلها بتاريخ في فترة لسه متوزعتش / Profit for this date was already paid out; use a date in an unpaid period';
  END IF;
  RETURN NEW;
END $function$;
REVOKE EXECUTE ON FUNCTION public.guard_finance_row_date() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS t_expenses_date_guard ON public.expenses;
CREATE TRIGGER t_expenses_date_guard BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.guard_finance_row_date();
DROP TRIGGER IF EXISTS t_purchases_date_guard ON public.purchases;
CREATE TRIGGER t_purchases_date_guard BEFORE INSERT OR UPDATE ON public.purchases
  FOR EACH ROW EXECUTE FUNCTION public.guard_finance_row_date();

CREATE OR REPLACE FUNCTION public.guard_attendance_date()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.work_date > public.business_today(NEW.company_id)
     AND (TG_OP = 'INSERT' OR NEW.work_date IS DISTINCT FROM OLD.work_date) THEN
    RAISE EXCEPTION 'مينفعش تسجل حضور ليوم لسه مجاش / Attendance can''t be recorded for a future day';
  END IF;
  RETURN NEW;
END $function$;
REVOKE EXECUTE ON FUNCTION public.guard_attendance_date() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS t_attendance_date_guard ON public.attendance;
CREATE TRIGGER t_attendance_date_guard BEFORE INSERT OR UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.guard_attendance_date();

-- 3. ---------------------------------------------------------------------------
-- Highest manual discount (% of the order) a cashier may give without a manager.
CREATE OR REPLACE FUNCTION public.pos_cashier_max_discount_pct()
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$ SELECT 20::numeric $$;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS client_request_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS orders_client_request_id_key
  ON public.orders (company_id, client_request_id) WHERE client_request_id IS NOT NULL;

DROP FUNCTION IF EXISTS public.create_pos_order_with_table(uuid, jsonb, jsonb, public.order_type, numeric, text, text, text, text, uuid, text, uuid, boolean, text);

CREATE FUNCTION public.create_pos_order_with_table(
  _branch_id uuid, _items jsonb, _payments jsonb,
  _order_type public.order_type DEFAULT 'takeaway'::public.order_type,
  _discount_amount numeric DEFAULT 0, _discount_reason text DEFAULT NULL::text,
  _customer_name text DEFAULT NULL::text, _customer_phone text DEFAULT NULL::text,
  _notes text DEFAULT NULL::text, _customer_id uuid DEFAULT NULL::uuid,
  _voucher_code text DEFAULT NULL::text, _partner_id uuid DEFAULT NULL::uuid,
  _on_partner_tab boolean DEFAULT false, _table_number text DEFAULT NULL::text,
  _client_request_id uuid DEFAULT NULL::uuid)
RETURNS TABLE(out_id uuid, out_number text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _id uuid; _num text; _subtotal numeric;
  _table text := left(NULLIF(btrim(COALESCE(_table_number, '')), ''), 20);
  _company uuid := public.current_company_id();
  _manual numeric := round(GREATEST(COALESCE(_discount_amount, 0), 0), 2);
  _cap numeric;
BEGIN
  IF _order_type = 'dine_in' AND _table IS NULL THEN RAISE EXCEPTION 'Table number is required'; END IF;

  -- Same cart sent twice (double tap, retry after a dropped connection): return the first order.
  IF _client_request_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('pos-order:' || _client_request_id::text, 0));
    SELECT o.id, o.order_number INTO _id, _num FROM public.orders o
     WHERE o.company_id = _company AND o.client_request_id = _client_request_id;
    IF _id IS NOT NULL THEN
      RETURN QUERY SELECT _id, _num;
      RETURN;
    END IF;
  END IF;

  IF _manual > 0 AND NULLIF(btrim(COALESCE(_discount_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'اكتب سبب الخصم / A discount needs a reason';
  END IF;

  SELECT c.out_id, c.out_number INTO _id, _num
    FROM public.create_pos_order(_branch_id, _items, _payments, _order_type, _discount_amount, _discount_reason,
      _customer_name, _customer_phone, _notes, _customer_id, _voucher_code, _partner_id, _on_partner_tab) c;

  IF _manual > 0 AND NOT (public.is_super_admin() OR public.has_permission('shifts.adjust_cash')) THEN
    SELECT o.subtotal INTO _subtotal FROM public.orders o WHERE o.id = _id;
    _cap := round(COALESCE(_subtotal, 0) * public.pos_cashier_max_discount_pct() / 100, 2);
    IF _manual > _cap THEN
      RAISE EXCEPTION 'أقصى خصم للكاشير % من الأوردر (% ). محتاج مدير / The cashier discount limit is % of the order (%). Ask a manager',
        public.pos_cashier_max_discount_pct() || '%', _cap, public.pos_cashier_max_discount_pct() || '%', _cap;
    END IF;
  END IF;

  UPDATE public.orders
     SET table_number = CASE WHEN _order_type = 'dine_in' THEN _table ELSE table_number END,
         client_request_id = _client_request_id
   WHERE id = _id;

  RETURN QUERY SELECT _id, _num;
END $function$;

REVOKE EXECUTE ON FUNCTION public.create_pos_order_with_table(uuid, jsonb, jsonb, public.order_type, numeric, text, text, text, text, uuid, text, uuid, boolean, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_pos_order_with_table(uuid, jsonb, jsonb, public.order_type, numeric, text, text, text, text, uuid, text, uuid, boolean, text, uuid) TO authenticated, service_role;
