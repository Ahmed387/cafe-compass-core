-- =====================================================================
-- Home summary (owner request 2026-12-02): on login, one clear answer to
-- "did I make or lose money, what stock do I have and what is it worth".
--   * Profit uses the same P&L as everywhere else (_range_pnl), then ALSO takes
--     off salaries owed for the days in the range that have no salary line yet,
--     so every cost is counted (range_pnl alone only counts recorded payroll).
--   * Stock value = quantity on hand × current average cost, per accessible branch.
--   * "How was the cafe": orders, average bill, best sellers, payment split,
--     expenses by category, busiest hours, for any range.
-- Read-only function. Runs as one transaction in the Supabase SQL Editor.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.home_summary(_from date, _to date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  _company uuid := public.current_company_id();
  _today date;
  _can_profit boolean; _can_stock boolean; _can_sales boolean;
  _pnl jsonb; _accrued numeric := 0; _salary_month numeric := 0;
  _m date; _m1 date; _a date; _b date; _unpaid numeric;
  _stock jsonb; _story jsonb;
BEGIN
  IF public.current_profile_id() IS NULL OR _company IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from THEN RAISE EXCEPTION 'Choose a valid date range'; END IF;
  IF _to - _from > 400 THEN RAISE EXCEPTION 'Range too long'; END IF;

  _can_profit := public.is_super_admin() OR public.has_permission('reports.profit') OR public.has_permission('partners.view_profit');
  _can_stock := _can_profit OR public.has_permission('inventory.view');
  _can_sales := _can_profit OR public.has_permission('reports.sales');
  IF NOT (_can_profit OR _can_stock OR _can_sales) THEN RAISE EXCEPTION 'Not authorized'; END IF;

  _today := public.business_today(_company);

  -- Profit ---------------------------------------------------------------
  IF _can_profit THEN
    _pnl := public._range_pnl(_company, _from, _to);
    -- Salaries not yet issued, spread over each month's days, only up to today.
    _m := date_trunc('month', _from)::date;
    WHILE _m <= LEAST(_to, _today) LOOP
      _m1 := (_m + interval '1 month - 1 day')::date;
      _a := GREATEST(_m, _from);
      _b := LEAST(_m1, _to, _today);
      IF _b >= _a THEN
        SELECT COALESCE(SUM(l.prorated_salary) FILTER (WHERE NOT l.already_generated), 0),
               COALESCE(SUM(l.prorated_salary), 0)
          INTO _unpaid, _salary_month
          FROM public._payroll_lines(_company, _m, _m1) l;
        _accrued := _accrued + _unpaid * (_b - _a + 1) / (_m1 - _m + 1);
      END IF;
      _m := (_m + interval '1 month')::date;
    END LOOP;
    _accrued := round(_accrued, 2);
  END IF;

  -- Stock on hand ----------------------------------------------------------
  IF _can_stock THEN
    WITH s AS (
      SELECT ii.id, COALESCE(NULLIF(ii.name_ar, ''), ii.name) AS name, ii.unit,
             SUM(bs.quantity) AS qty, SUM(COALESCE(bs.bar_quantity, 0)) AS bar_qty,
             COALESCE(ii.cost_per_unit, 0) AS cost, COALESCE(ii.min_qty, 0) AS min_qty
        FROM public.inventory_items ii
        LEFT JOIN public.branch_stock bs ON bs.item_id = ii.id AND public.can_access_branch(bs.branch_id)
       WHERE ii.company_id = _company AND ii.is_active
       GROUP BY ii.id
    )
    SELECT jsonb_build_object(
      'value', round(COALESCE(SUM(GREATEST(qty, 0) * cost), 0), 2),
      'bar_value', round(COALESCE(SUM(GREATEST(LEAST(bar_qty, qty), 0) * cost), 0), 2),
      'items_total', COUNT(*),
      'items_in_stock', COUNT(*) FILTER (WHERE qty > 0),
      'items_out', COUNT(*) FILTER (WHERE COALESCE(qty, 0) <= 0),
      'items_negative', COUNT(*) FILTER (WHERE qty < 0),
      'items_low', COUNT(*) FILTER (WHERE min_qty > 0 AND COALESCE(qty, 0) <= min_qty),
      'items_no_cost', COUNT(*) FILTER (WHERE qty > 0 AND cost = 0),
      'top', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', t.name, 'unit', t.unit, 'qty', round(t.qty, 3),
                         'value', round(t.qty * t.cost, 2)) ORDER BY t.qty * t.cost DESC)
                  FROM (SELECT * FROM s WHERE qty > 0 ORDER BY qty * cost DESC LIMIT 8) t), '[]'::jsonb))
      INTO _stock FROM s;
  END IF;

  -- How the cafe did in the range ----------------------------------------------
  IF _can_sales THEN
    WITH o AS (
      SELECT o.* FROM public.orders o
       WHERE o.company_id = _company AND public.can_access_branch(o.branch_id)
         AND o.business_date BETWEEN _from AND _to
         AND o.status IN ('completed', 'pending', 'refunded', 'partially_refunded')
    )
    SELECT jsonb_build_object(
      'orders', (SELECT COUNT(*) FROM o),
      'cancelled', (SELECT COUNT(*) FROM public.orders x WHERE x.company_id = _company
                     AND x.business_date BETWEEN _from AND _to AND x.status = 'cancelled'),
      'avg_bill', (SELECT round(COALESCE(AVG(total), 0), 2) FROM o),
      'customers', (SELECT COUNT(DISTINCT customer_id) FROM o WHERE customer_id IS NOT NULL),
      'top_products', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', p.name, 'qty', p.qty, 'revenue', round(p.rev, 2)) ORDER BY p.qty DESC)
         FROM (SELECT COALESCE(NULLIF(pr.name_ar, ''), pr.name, btrim(oi.product_name)) AS name, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS rev
                 FROM o JOIN public.order_items oi ON oi.order_id = o.id AND oi.status = 'active'
                 LEFT JOIN public.products pr ON pr.id = oi.product_id
                GROUP BY 1 ORDER BY 2 DESC LIMIT 5) p), '[]'::jsonb),
      'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('method', k, 'amount', round(v, 2)) ORDER BY v DESC)
         FROM (SELECT public.tender_key(op.method_key) k, SUM(op.amount) v
                 FROM o JOIN public.order_payments op ON op.order_id = o.id GROUP BY 1) pm), '[]'::jsonb),
      'busiest_hours', COALESCE((SELECT jsonb_agg(jsonb_build_object('hour', h, 'orders', n) ORDER BY n DESC)
         FROM (SELECT extract(hour FROM created_at AT TIME ZONE 'Africa/Cairo')::int h, COUNT(*) n
                 FROM o GROUP BY 1 ORDER BY 2 DESC LIMIT 3) bh), '[]'::jsonb),
      'by_day', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', d, 'orders', n, 'sales', round(t, 2)) ORDER BY d)
         FROM (SELECT business_date d, COUNT(*) n, SUM(total) t FROM o GROUP BY 1) bd), '[]'::jsonb)
    ) INTO _story;

    IF _can_profit THEN
      _story := _story || jsonb_build_object('expenses_by_category', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('name', c.name, 'amount', round(c.amt, 2)) ORDER BY c.amt DESC)
          FROM (SELECT COALESCE(NULLIF(ec.name_ar, ''), ec.name, 'أخرى') AS name, SUM(e.amount) amt
                  FROM public.expenses e LEFT JOIN public.expense_categories ec ON ec.id = e.category_id
                 WHERE e.company_id = _company AND e.status = 'active' AND e.approved_at IS NOT NULL
                   AND e.expense_date BETWEEN _from AND _to
                 GROUP BY 1) c), '[]'::jsonb));
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'from', _from, 'to', _to, 'today', _today, 'as_of', now(),
    'can_profit', _can_profit, 'can_stock', _can_stock, 'can_sales', _can_sales,
    'pnl', _pnl,
    'salaries_accrued', CASE WHEN _can_profit THEN _accrued END,
    'net_full', CASE WHEN _can_profit THEN round((_pnl->>'net_profit')::numeric - _accrued, 2) END,
    'stock', _stock,
    'story', _story);
END $function$;

REVOKE ALL ON FUNCTION public.home_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.home_summary(date, date) TO authenticated, service_role;

-- The dashboard refreshes by itself; tell PostgREST about the new function now.
NOTIFY pgrst, 'reload schema';
