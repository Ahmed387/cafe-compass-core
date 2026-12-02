-- Fixes from the full-cycle trial (2026-12-02): 3 days of sales, purchases, stocktake, payroll,
-- partners and payouts on a copy of the system. Each block says what was wrong, with the trial example.

-- 1. Stocktake counted the bar on its own, but sales take from the whole stock -----------------------
--    Example: 6,000 ml milk moved to the bar, 2,800 ml sold. The bar count expected 6,000, so counting
--    3,100 showed a fake shortage of 2,900 ml (133.40 EGP) and took the milk off stock a second time.
--    Now, while the place runs as one stock (the default), the count is for the whole place.
CREATE OR REPLACE FUNCTION public.stocktake_preview(_branch_id uuid, _scope text)
 RETURNS TABLE(item_id uuid, name text, unit text, location text, unit_cost numeric, since timestamp with time zone, start_qty numeric, transfers_in numeric, transfers_out numeric, consumption numeric, purchases numeric, other numeric, expected numeric, allowance numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.has_permission('inventory.view') OR public.is_super_admin()) OR NOT public.can_access_branch(_branch_id) THEN
    RAISE EXCEPTION 'Not allowed'; END IF;
  IF public.stock_single_location(_branch_id) THEN
    -- One stock for the whole place: sales take from the total, so the count is the total
    -- (main + bar together). Transfers just move stock inside the place, so they are left out.
    RETURN QUERY
    WITH base AS (
      SELECT i.id, COALESCE(NULLIF(i.name_ar,''), i.name) AS nm, i.unit AS un, COALESCE(i.cost_per_unit,0) AS cost,
        COALESCE(i.waste_pct, 0) AS wpct, COALESCE(bs.quantity,0) AS cur,
        (SELECT max(s.created_at) FROM public.stocktake_lines sl JOIN public.stocktakes s ON s.id = sl.stocktake_id
          WHERE sl.item_id = i.id AND s.branch_id = _branch_id) AS last_at
      FROM public.inventory_items i
      LEFT JOIN public.branch_stock bs ON bs.item_id = i.id AND bs.branch_id = _branch_id
      WHERE i.company_id = public.current_company_id() AND i.is_active
    ),
    mv AS (
      SELECT b.id,
        COALESCE(-sum(m.quantity) FILTER (WHERE m.movement_type IN ('sale_consumption','sale_return')),0) cons,
        COALESCE(sum(m.quantity) FILTER (WHERE m.movement_type='purchase'),0) pur,
        COALESCE(sum(m.quantity) FILTER (WHERE m.movement_type NOT IN ('transfer_in','transfer_out','sale_consumption','sale_return','purchase')),0) oth
      FROM base b LEFT JOIN public.stock_movements m ON m.item_id = b.id AND m.branch_id = _branch_id
        AND m.created_at > COALESCE(b.last_at, '-infinity'::timestamptz) AND m.voided_at IS NULL
      GROUP BY b.id
    )
    SELECT b.id, b.nm, b.un, 'main'::text, b.cost, b.last_at,
      b.cur - (- mv.cons + mv.pur + mv.oth),
      0::numeric, 0::numeric, mv.cons, mv.pur, mv.oth, b.cur, round(GREATEST(mv.cons,0) * b.wpct / 100.0, 4)
    FROM base b JOIN mv ON mv.id = b.id
    ORDER BY b.nm;
    RETURN;
  END IF;

  RETURN QUERY
  WITH locs AS (SELECT unnest(CASE _scope WHEN 'both' THEN ARRAY['main','bar'] ELSE ARRAY[_scope] END) AS loc),
  base AS (
    SELECT i.id, COALESCE(NULLIF(i.name_ar,''), i.name) AS nm, i.unit AS un, COALESCE(i.cost_per_unit,0) AS cost, l.loc,
      COALESCE(i.waste_pct, 0) AS wpct,
      CASE WHEN l.loc='bar' THEN COALESCE(bs.bar_quantity,0) ELSE COALESCE(bs.quantity,0) - COALESCE(bs.bar_quantity,0) END AS cur,
      (SELECT max(s.created_at) FROM public.stocktake_lines sl JOIN public.stocktakes s ON s.id = sl.stocktake_id
        WHERE sl.item_id = i.id AND sl.location = l.loc AND s.branch_id = _branch_id) AS last_at
    FROM public.inventory_items i CROSS JOIN locs l
    LEFT JOIN public.branch_stock bs ON bs.item_id = i.id AND bs.branch_id = _branch_id
    WHERE i.company_id = public.current_company_id() AND i.is_active
  ),
  mv AS (
    SELECT b.id, b.loc,
      COALESCE(sum(m.quantity) FILTER (WHERE m.movement_type='transfer_in'),0) tin,
      COALESCE(-sum(m.quantity) FILTER (WHERE m.movement_type='transfer_out'),0) tout,
      COALESCE(-sum(m.quantity) FILTER (WHERE m.movement_type IN ('sale_consumption','sale_return')),0) cons,
      COALESCE(sum(m.quantity) FILTER (WHERE m.movement_type='purchase'),0) pur,
      COALESCE(sum(m.quantity) FILTER (WHERE m.movement_type NOT IN ('transfer_in','transfer_out','sale_consumption','sale_return','purchase')),0) oth
    FROM base b LEFT JOIN public.stock_movements m ON m.item_id = b.id AND m.branch_id = _branch_id AND m.location = b.loc
      AND m.created_at > COALESCE(b.last_at, '-infinity'::timestamptz) AND m.voided_at IS NULL
    GROUP BY b.id, b.loc
  )
  SELECT b.id, b.nm, b.un, b.loc, b.cost, b.last_at,
    b.cur - (mv.tin - mv.tout - mv.cons + mv.pur + mv.oth),
    mv.tin, mv.tout, mv.cons, mv.pur, mv.oth, b.cur, round(GREATEST(mv.cons,0) * b.wpct / 100.0, 4)
  FROM base b JOIN mv ON mv.id = b.id AND mv.loc = b.loc
  ORDER BY b.nm, b.loc;
END $function$;

CREATE OR REPLACE FUNCTION public.submit_stocktake(_branch_id uuid, _scope text, _counts jsonb, _notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _id uuid; _r record; _c jsonb; _counted numeric; _delta numeric; _net numeric; _short numeric := 0;
  _company uuid := public.current_company_id(); _since timestamptz; _hr numeric;
BEGIN
  IF NOT (public.has_permission('inventory.adjust') OR public.is_super_admin()) OR NOT public.can_access_branch(_branch_id) THEN
    RAISE EXCEPTION 'اعتماد الجرد للمدير فقط'; END IF;
  IF _scope NOT IN ('bar','main','both') THEN RAISE EXCEPTION 'نطاق غير صالح'; END IF;
  INSERT INTO public.stocktakes(company_id, branch_id, scope, notes, created_by)
    VALUES (_company, _branch_id, _scope, _notes, public.current_profile_id()) RETURNING id INTO _id;
  FOR _r IN SELECT * FROM public.stocktake_preview(_branch_id, _scope) LOOP
    SELECT e INTO _c FROM jsonb_array_elements(_counts) e
      WHERE (e->>'item_id')::uuid = _r.item_id AND e->>'location' = _r.location LIMIT 1;
    CONTINUE WHEN _c IS NULL OR _c->>'counted' IS NULL OR _c->>'counted' = '';
    _counted := (_c->>'counted')::numeric;
    IF _counted < 0 THEN RAISE EXCEPTION 'كمية سالبة: %', _r.name; END IF;
    _delta := _counted - _r.expected;
    _net := CASE WHEN _delta < 0 THEN LEAST(_delta + _r.allowance, 0) ELSE _delta END;
    IF _net < 0 THEN _short := _short + (-_net) * _r.unit_cost; END IF;
    INSERT INTO public.stocktake_lines(stocktake_id, item_id, location, expected, counted, allowance, variance, net_variance, unit_cost)
      VALUES (_id, _r.item_id, _r.location, _r.expected, _counted, _r.allowance, _delta, _net, _r.unit_cost);
    INSERT INTO public.branch_stock(item_id, branch_id, quantity, bar_quantity) VALUES (_r.item_id, _branch_id, 0, 0)
      ON CONFLICT (item_id, branch_id) DO NOTHING;
    IF _r.location = 'bar' THEN
      UPDATE public.branch_stock SET bar_quantity = _counted, quantity = quantity + _delta, updated_at = now()
        WHERE item_id = _r.item_id AND branch_id = _branch_id;
    ELSE
      -- The bar can never hold more than the whole stock (matters when the place counts as one stock).
      UPDATE public.branch_stock SET quantity = quantity + _delta,
             bar_quantity = LEAST(bar_quantity, GREATEST(quantity + _delta, 0)), updated_at = now()
        WHERE item_id = _r.item_id AND branch_id = _branch_id;
    END IF;
    INSERT INTO public.stock_movements(company_id, branch_id, item_id, movement_type, quantity, unit_cost, balance_after, reference_type, reference_id, reason, created_by, location)
      VALUES (_company, _branch_id, _r.item_id, 'stocktake', _delta, _r.unit_cost, _counted, 'stocktake', _id, 'جرد', public.current_profile_id(), _r.location);
  END LOOP;
  SELECT min(since) INTO _since FROM public.stocktake_preview(_branch_id, _scope) WHERE false;
  SELECT COALESCE(sum(p.amount),0) INTO _hr FROM public.staff_penalties p
    WHERE p.company_id = _company AND p.created_at > COALESCE(
      (SELECT max(created_at) FROM public.stocktakes WHERE branch_id = _branch_id AND id <> _id), '-infinity'::timestamptz);
  UPDATE public.stocktakes SET shortage_cost = GREATEST(_short - _hr, 0), hr_waste_credit = _hr WHERE id = _id;
  PERFORM public.log_audit('stocktake.approve','inventory','stocktake',_id,NULL,
    jsonb_build_object('scope',_scope,'shortage_cost',GREATEST(_short - _hr,0),'hr_credit',_hr),_notes,_branch_id);
  RETURN _id;
END $function$;

-- 1b. In the one-stock mode a sale now takes from the bar first (down to zero), and the rest from the
--     warehouse, so the bar column shows what is really behind the counter. Sales are never blocked.
--     Example: coffee bar 600 g, warehouse 348 g, sell 52 g -> bar 548 g (before: bar stayed 600 g).
DO $patch$
DECLARE _def text; _new text;
BEGIN
  _def := replace(pg_get_functiondef('public.apply_stock_movement(uuid,uuid,stock_movement_type,numeric,numeric,text,text,uuid)'::regprocedure), E'\r', '');
  IF position('sale takes from the bar first' IN _def) > 0 THEN RETURN; END IF;
  _new := replace(_def,
    -- E'\r' is stripped so the match works whatever line endings this file was saved with.
    replace('bar_quantity = CASE WHEN _loc = ''bar'' THEN public.branch_stock.bar_quantity + _qty
                        ELSE LEAST(public.branch_stock.bar_quantity, public.branch_stock.quantity + _qty) END,', E'\r', ''),
    'bar_quantity = CASE WHEN _loc = ''bar'' THEN public.branch_stock.bar_quantity + _qty
                        -- one-stock mode: a sale takes from the bar first (sale takes from the bar first)
                        WHEN _type IN (''sale_consumption'', ''sale_return'') THEN
                          LEAST(GREATEST(public.branch_stock.bar_quantity + _qty, 0), GREATEST(public.branch_stock.quantity + _qty, 0))
                        ELSE LEAST(public.branch_stock.bar_quantity, public.branch_stock.quantity + _qty) END,');
  IF _new = _def THEN RAISE EXCEPTION 'apply_stock_movement patch did not apply'; END IF;
  EXECUTE _new;
END $patch$;

-- 2. Cancelling a paid purchase now gives the money back -------------------------------------------
--    Example: invoice INV-SIM-003, sugar 40 EGP paid cash. Cancelling it took the sugar off stock, but
--    the 40 EGP stayed out of the cash box. Now whatever left the cash box (or the drawer) for this
--    invoice comes back in, minus any cash the supplier already refunded on a return.
CREATE OR REPLACE FUNCTION public.cancel_purchase(_purchase_id uuid, _reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _p public.purchases; _r record; _drawer numeric; _acc uuid;
BEGIN
  IF public.current_profile_id() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_permission('purchases.cancel') OR public.has_permission('purchases.create') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 3 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT * INTO _p FROM public.purchases WHERE id = _purchase_id AND company_id = public.current_company_id() FOR UPDATE;
  IF _p.id IS NULL THEN RAISE EXCEPTION 'Purchase not found'; END IF;
  IF NOT public.can_access_branch(_p.branch_id) THEN RAISE EXCEPTION 'Not authorized for this branch'; END IF;
  IF _p.status = 'cancelled' THEN RAISE EXCEPTION 'This purchase is already cancelled'; END IF;

  IF _p.status = 'received' THEN
    FOR _r IN SELECT item_id, quantity, unit_cost FROM public.purchase_items WHERE purchase_id = _purchase_id LOOP
      PERFORM public.apply_stock_movement(_p.branch_id, _r.item_id, 'adjustment', -_r.quantity, _r.unit_cost,
        'Purchase cancelled: ' || _reason, 'purchase', _purchase_id);
    END LOOP;
  END IF;

  -- Money back: what this invoice took out of each cash account, less what already came back.
  FOR _r IN
    SELECT ct.account_id, round(SUM(CASE WHEN ct.direction = 'out' THEN ct.amount ELSE -ct.amount END), 2) AS net
      FROM public.cash_transactions ct
     WHERE ct.company_id = _p.company_id AND ct.reference_type = 'purchase' AND ct.reference_id = _purchase_id
       AND ct.status = 'active'
     GROUP BY ct.account_id
  LOOP
    IF _r.net > 0 THEN
      PERFORM public.post_cash_txn(_p.company_id, _r.account_id, 'in', _r.net, 'purchase_cancel_refund', 'cash',
        public.business_today(_p.company_id), 'purchase', _purchase_id,
        'إلغاء فاتورة شراء ' || COALESCE(_p.invoice_number, '') || ': الفلوس رجعت', NULL, false);
    END IF;
  END LOOP;
  -- Paid from the shift drawer: that cash goes back to the main cash box.
  SELECT COALESCE(SUM(amount), 0) INTO _drawer FROM public.purchase_payments
   WHERE purchase_id = _purchase_id AND source = 'drawer';
  IF _drawer > 0 THEN
    _acc := public.default_cash_account(_p.company_id, 'cash');
    IF _acc IS NOT NULL THEN
      PERFORM public.post_cash_txn(_p.company_id, _acc, 'in', _drawer, 'purchase_cancel_refund', 'cash',
        public.business_today(_p.company_id), 'purchase', _purchase_id,
        'إلغاء فاتورة شراء ' || COALESCE(_p.invoice_number, '') || ': فلوس الدرج رجعت الخزنة', NULL, false);
    END IF;
  END IF;

  UPDATE public.purchases SET status = 'cancelled', cancel_reason = _reason WHERE id = _purchase_id;
  PERFORM public.log_audit('purchase.cancel','purchases','purchases',_purchase_id,
    jsonb_build_object('status',_p.status), jsonb_build_object('status','cancelled'), _reason, _p.branch_id);
  RETURN _purchase_id;
END $function$;

-- 3. Reversing a partner's dividend payout (or cancelling a partner advance) counted the money twice ---
--    Example: 246.90 paid to a partner, then reversed. The reversal added 246.90 back AND hid the original
--    payment, so "all money" showed 6,662.70 instead of 6,415.80. Now the original payment stays and the
--    reversal cancels it out, like every other reversal in the treasury.
DO $patch$
DECLARE _fn text; _def text; _new text;
BEGIN
  FOREACH _fn IN ARRAY ARRAY['public.reverse_partner_dividend_payout(uuid,text)', 'public.cancel_partner_advance(uuid,text)'] LOOP
    _def := replace(pg_get_functiondef(_fn::regprocedure), E'\r', '');
    _new := regexp_replace(_def, '\n\s*UPDATE public\.cash_transactions SET status = ''reversed'' WHERE id = _c\.id;', '', 'g');
    IF _new <> _def THEN EXECUTE _new; END IF;
  END LOOP;
END $patch$;

-- Repair any payment already reversed this way (none on the live system when this was written).
UPDATE public.cash_transactions o SET status = 'active'
 WHERE o.status = 'reversed'
   AND EXISTS (SELECT 1 FROM public.cash_transactions r WHERE r.reversal_of = o.id AND r.status = 'active');

-- ════════════════════════════════════════════════════════════════════════════
-- 4. Editing a recipe no longer changes the cost of cups already sold.
--    Example: latte recipe 18 g coffee, 40 cups sold this morning at 9.00 each.
--    At 3 PM the owner changes it to 20 g. Before: all 40 morning cups jumped to
--    10.00 (profit of the morning dropped 40.00 with no real change).
--    After: each sold line keeps the recipe it was made with (recipe_snapshot);
--    only cups sold after 3 PM use 20 g. A price change of the coffee itself
--    (new purchase / average cost) still flows into lines as before.
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS recipe_snapshot jsonb;

CREATE OR REPLACE FUNCTION public.trg_order_item_recipe_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.recipe_snapshot IS NULL AND NEW.product_id IS NOT NULL THEN
    SELECT jsonb_agg(jsonb_build_object('i', pr.item_id, 'q', pr.quantity))
      INTO NEW.recipe_snapshot
      FROM public.product_recipes pr
     WHERE pr.product_id = NEW.product_id AND (pr.size_id IS NULL OR pr.size_id = NEW.size_id);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS order_item_recipe_snapshot ON public.order_items;
CREATE TRIGGER order_item_recipe_snapshot BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.trg_order_item_recipe_snapshot();

-- Lines already sold keep today's recipe from now on (that is what they cost today).
UPDATE public.order_items oi SET recipe_snapshot = s.snap
  FROM (SELECT oi2.id, jsonb_agg(jsonb_build_object('i', pr.item_id, 'q', pr.quantity)) AS snap
          FROM public.order_items oi2
          JOIN public.product_recipes pr ON pr.product_id = oi2.product_id
                                        AND (pr.size_id IS NULL OR pr.size_id = oi2.size_id)
         WHERE oi2.recipe_snapshot IS NULL AND oi2.status = 'active'
         GROUP BY oi2.id) s
 WHERE oi.id = s.id;

DO $do$
DECLARE _def text;
BEGIN
  _def := replace(pg_get_functiondef('public.recost_sales(uuid,text)'::regprocedure), E'\r', '');
  IF position('recipe_snapshot' in _def) = 0 THEN
    _def := replace(_def,
      'od.business_date, COALESCE(oi.product_id, pm.id) AS pid',
      'od.business_date, oi.recipe_snapshot AS snap, COALESCE(oi.product_id, pm.id) AS pid');
    _def := replace(_def,
      replace('round(SUM(pr.quantity * c.cost), 2) AS new_c,
           round(SUM(pr.quantity * c.cost * COALESCE(i.waste_pct, 0) / 100.0), 4) AS new_w
      FROM lines l
      JOIN public.product_recipes pr ON pr.product_id = l.pid AND (pr.size_id IS NULL OR pr.size_id = l.sid)
      JOIN public.inventory_items i ON i.id = pr.item_id', E'\r', ''),
      'round(SUM(pr.quantity * c.cost), 2) AS new_c,
           round(SUM(pr.quantity * c.cost * COALESCE(i.waste_pct, 0) / 100.0), 4) AS new_w
      FROM lines l
      CROSS JOIN LATERAL (
        SELECT (e->>''i'')::uuid AS item_id, (e->>''q'')::numeric AS quantity
          FROM jsonb_array_elements(l.snap) e WHERE l.snap IS NOT NULL
        UNION ALL
        SELECT r.item_id, r.quantity FROM public.product_recipes r
         WHERE l.snap IS NULL AND r.product_id = l.pid AND (r.size_id IS NULL OR r.size_id = l.sid)) pr
      JOIN public.inventory_items i ON i.id = pr.item_id');
    IF position('recipe_snapshot' in _def) = 0 OR position('jsonb_array_elements(l.snap)' in _def) = 0 THEN
      RAISE EXCEPTION 'recost_sales patch did not apply';
    END IF;
    EXECUTE _def;
  END IF;
END $do$;

-- ════════════════════════════════════════════════════════════════════════════
-- 5. A product's cost follows its ingredients' prices.
--    Example (live data today): "كوكونت فرابيه" shows cost 0.00 although its
--    recipe (9 ingredients) costs 74.76 at today's prices. Products' cost was
--    only computed when the recipe was saved, so later purchases never moved it.
--    After: any change to an ingredient's cost, or to a recipe, refreshes the cost
--    of every product using it, and all products are refreshed once now.
-- ════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.refresh_product_cost(_product_id uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _c numeric; _size uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.product_recipes WHERE product_id = _product_id AND size_id IS NULL) THEN
    SELECT SUM(pr.quantity * COALESCE(i.cost_per_unit, 0)) INTO _c
      FROM public.product_recipes pr JOIN public.inventory_items i ON i.id = pr.item_id
     WHERE pr.product_id = _product_id AND pr.size_id IS NULL;
  ELSE
    -- Only sized recipes: use the first size (the one shown first on the menu).
    SELECT ps.id INTO _size FROM public.product_sizes ps
     WHERE ps.product_id = _product_id
       AND EXISTS (SELECT 1 FROM public.product_recipes r WHERE r.size_id = ps.id)
     ORDER BY ps.is_active DESC, ps.display_order LIMIT 1;
    IF _size IS NULL THEN RETURN NULL; END IF;
    SELECT SUM(pr.quantity * COALESCE(i.cost_per_unit, 0)) INTO _c
      FROM public.product_recipes pr JOIN public.inventory_items i ON i.id = pr.item_id
     WHERE pr.product_id = _product_id AND pr.size_id = _size;
  END IF;
  _c := round(COALESCE(_c, 0), 4);
  UPDATE public.products SET cost = _c WHERE id = _product_id AND cost IS DISTINCT FROM _c;
  RETURN _c;
END $$;
REVOKE ALL ON FUNCTION public.refresh_product_cost(uuid) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.trg_item_cost_refresh_products()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _p uuid;
BEGIN
  FOR _p IN SELECT DISTINCT product_id FROM public.product_recipes WHERE item_id = NEW.id LOOP
    PERFORM public.refresh_product_cost(_p);
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS item_cost_refresh_products ON public.inventory_items;
CREATE TRIGGER item_cost_refresh_products AFTER UPDATE OF cost_per_unit ON public.inventory_items
  FOR EACH ROW WHEN (OLD.cost_per_unit IS DISTINCT FROM NEW.cost_per_unit)
  EXECUTE FUNCTION public.trg_item_cost_refresh_products();

CREATE OR REPLACE FUNCTION public.trg_recipe_refresh_product_cost()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN PERFORM public.refresh_product_cost(NEW.product_id); END IF;
  IF TG_OP IN ('DELETE', 'UPDATE') THEN PERFORM public.refresh_product_cost(OLD.product_id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS recipe_refresh_product_cost ON public.product_recipes;
CREATE TRIGGER recipe_refresh_product_cost AFTER INSERT OR UPDATE OR DELETE ON public.product_recipes
  FOR EACH ROW EXECUTE FUNCTION public.trg_recipe_refresh_product_cost();

SELECT public.refresh_product_cost(p.id) FROM public.products p
 WHERE EXISTS (SELECT 1 FROM public.product_recipes r WHERE r.product_id = p.id);

-- ════════════════════════════════════════════════════════════════════════════
-- 6. Undo a salary payment (paid by mistake / wrong person / wrong month).
--    Example from the trial: Mona's November salary 3,000 paid, with a 500
--    advance deducted (net 2,500 out of the cash box). Before: no way back.
--    After: "إلغاء الصرف" returns 2,500 to the same cash box, the advance is
--    open again (500 still owed), penalties/bonuses go back to unsettled, and
--    the salary leaves the P&L. Refused if profits for that period were paid out.
-- ════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.cancel_salary_payment(_payment_id uuid, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _s public.salary_payments; _actor uuid := public.current_profile_id(); _r record; _back numeric := 0;
BEGIN
  IF _actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.has_permission('payroll.manage') OR public.is_super_admin()) THEN RAISE EXCEPTION 'not authorized'; END IF;
  IF length(trim(COALESCE(_reason, ''))) < 3 THEN RAISE EXCEPTION 'اكتب سبب الإلغاء'; END IF;

  SELECT * INTO _s FROM public.salary_payments
   WHERE id = _payment_id AND company_id = public.current_company_id() FOR UPDATE;
  IF _s.id IS NULL THEN RAISE EXCEPTION 'المرتب ده مش موجود'; END IF;
  IF _s.status <> 'active' THEN RAISE EXCEPTION 'المرتب ده اتلغى قبل كده'; END IF;
  IF EXISTS (SELECT 1 FROM public.profit_distributions d
              WHERE d.company_id = _s.company_id AND d.status = 'active' AND d.range_from IS NOT NULL
                AND d.range_from <= public.salary_cost_to(_s) AND d.range_to >= public.salary_cost_from(_s)) THEN
    RAISE EXCEPTION 'أرباح الفترة دي اتوزعت خلاص، فمينفعش نلغي المرتب. ألغِ التوزيع الأول.';
  END IF;

  -- Money back to each account it came out of.
  FOR _r IN
    SELECT ct.account_id, round(SUM(CASE WHEN ct.direction = 'out' THEN ct.amount ELSE -ct.amount END), 2) AS net
      FROM public.cash_transactions ct
     WHERE ct.company_id = _s.company_id AND ct.reference_type = 'salary_payment' AND ct.reference_id = _s.id
       AND ct.status = 'active'
     GROUP BY ct.account_id
  LOOP
    IF _r.net > 0 THEN
      PERFORM public.post_cash_txn(_s.company_id, _r.account_id, 'in', _r.net, 'salary_cancel_refund', 'cash',
        public.business_today(_s.company_id), 'salary_payment', _s.id, 'إلغاء صرف مرتب: الفلوس رجعت', NULL, false);
      _back := _back + _r.net;
    END IF;
  END LOOP;

  -- Deductions taken by this salary are owed again.
  FOR _r IN SELECT * FROM public.payroll_deductions WHERE salary_payment_id = _s.id LOOP
    IF _r.source_type = 'advance' THEN
      UPDATE public.employee_advances SET deducted_amount = GREATEST(round(deducted_amount - _r.amount, 2), 0),
        settled_payment_id = NULL, settled_at = NULL
       WHERE id = _r.source_id;
    ELSIF _r.source_type = 'penalty' THEN
      UPDATE public.staff_penalties SET deducted_amount = GREATEST(round(deducted_amount - _r.amount, 2), 0),
        is_settled = false, payroll_id = NULL
       WHERE id = _r.source_id;
    END IF;
  END LOOP;
  DELETE FROM public.payroll_deductions WHERE salary_payment_id = _s.id;
  UPDATE public.staff_bonuses SET is_settled = false, payroll_id = NULL WHERE payroll_id = _s.id;

  UPDATE public.salary_payments SET status = 'cancelled', updated_at = now(),
    notes = trim(both ' ' FROM COALESCE(notes, '') || ' [اتلغى: ' || trim(_reason) || ']')
   WHERE id = _s.id;

  PERFORM public.log_audit('payroll.cancel_payment', 'payroll', 'salary_payments', _s.id,
    to_jsonb(_s), jsonb_build_object('status', 'cancelled', 'money_back', _back), _reason, NULL);
  RETURN jsonb_build_object('money_back', _back);
END $$;
REVOKE ALL ON FUNCTION public.cancel_salary_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_salary_payment(uuid, text) TO authenticated;

-- ════════════════════════════════════════════════════════════════════════════
-- 7. "اقترح الكميات" for the bar works from the first day.
--    Example from the trial: first day, milk 10,000 ml in the store, bar empty,
--    no sales yet. Before: every suggestion was 0 ("مخزن الكافيه مكفّي").
--    Day 2 with 2,800 ml sold on day 1: before it divided by 7 days (400/day),
--    after it divides by the 1 day of history (2,800/day → 5,600 for 2 days).
--    After, with no sales yet at all: a quarter of the store stock of each item
--    used in a recipe (milk → 2,500 ml), until there is real history.
-- ════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.bar_refill_suggestions(_branch_id uuid, _days integer DEFAULT 2)
 RETURNS TABLE(item_id uuid, name text, unit text, main_qty numeric, bar_qty numeric, bar_min numeric, daily_use numeric, suggested numeric)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _hist numeric;
BEGIN
  IF NOT public.has_permission('inventory.view') OR NOT public.can_access_branch(_branch_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  -- Days of sales history we really have (1 to 7); NULL = nothing sold yet.
  SELECT LEAST(GREATEST(EXTRACT(EPOCH FROM now() - MIN(sm.created_at)) / 86400.0, 1), 7) INTO _hist
    FROM public.stock_movements sm
   WHERE sm.branch_id = _branch_id AND sm.movement_type = 'sale_consumption'
     AND sm.created_at >= now() - interval '7 days';
  RETURN QUERY
  WITH use7 AS (
    SELECT sm.item_id, GREATEST(SUM(-sm.quantity), 0) / COALESCE(_hist, 7) AS per_day
      FROM public.stock_movements sm
     WHERE sm.branch_id = _branch_id AND sm.movement_type IN ('sale_consumption', 'sale_return')
       AND sm.created_at >= now() - interval '7 days'
     GROUP BY sm.item_id
  ), base AS (
    SELECT i.id, COALESCE(NULLIF(i.name_ar, ''), i.name) AS nm, i.unit AS un,
           COALESCE(bs.quantity, 0) - COALESCE(bs.bar_quantity, 0) AS main_q,
           COALESCE(bs.bar_quantity, 0) AS bar_q, COALESCE(i.bar_min_qty, 0) AS bmin,
           COALESCE(u.per_day, 0) AS per_day,
           EXISTS (SELECT 1 FROM public.product_recipes r WHERE r.item_id = i.id) AS in_recipe
      FROM public.inventory_items i
      LEFT JOIN public.branch_stock bs ON bs.item_id = i.id AND bs.branch_id = _branch_id
      LEFT JOIN use7 u ON u.item_id = i.id
     WHERE i.company_id = public.current_company_id() AND i.is_active
  ), need AS (
    SELECT b.*, CASE
        WHEN _hist IS NULL AND b.in_recipe AND b.bmin = 0 THEN GREATEST(b.main_q * 0.25 - b.bar_q, 0)
        ELSE GREATEST(GREATEST(b.bmin, b.per_day * GREATEST(_days, 1)) - b.bar_q, 0) END AS want
      FROM base b
  )
  SELECT n.id, n.nm, n.un, round(n.main_q, 3), round(n.bar_q, 3), n.bmin, round(n.per_day, 3),
         CASE WHEN n.main_q <= 0 THEN 0
              ELSE LEAST(n.main_q,
                CASE WHEN lower(n.un) IN ('pcs', 'piece', 'pc', 'unit', 'box') THEN ceil(n.want)
                     ELSE round(n.want, 1) END) END
    FROM need n
   ORDER BY (n.bar_q < 0) DESC, n.nm;
END $function$;

-- ════════════════════════════════════════════════════════════════════════════
-- 8. Partner's "estimated share" takes off the operating reserve first,
--    exactly like the real payout does.
--    Example from the trial: net profit 1,541.00, partner 25%, reserve 10%.
--    Before: estimate 385.25 (1,541.00 × 25%). The payout then paid 346.73.
--    After: estimate (1,541.00 − 154.10) × 25% = 346.73, same as the payout.
-- ════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public._after_operating_reserve(_net numeric)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _cfg jsonb := public.operating_reserve_settings(); _t text; _v numeric;
BEGIN
  IF COALESCE(_net, 0) <= 0 THEN RETURN 0; END IF;
  _t := COALESCE(_cfg->>'operating_reserve_type', 'percent');
  _v := GREATEST(COALESCE((_cfg->>'operating_reserve_value')::numeric, 0), 0);
  RETURN GREATEST(round(_net - CASE WHEN _t = 'amount' THEN LEAST(_v, _net)
                                    ELSE round(_net * LEAST(_v, 100) / 100.0, 2) END, 2), 0);
END $$;
REVOKE ALL ON FUNCTION public._after_operating_reserve(numeric) FROM PUBLIC, anon;

DO $do$
DECLARE _def text;
BEGIN
  _def := replace(pg_get_functiondef('public.my_partner_dashboard(date,date)'::regprocedure), E'\r', '');
  IF position('_after_operating_reserve' in _def) = 0 THEN
    _def := replace(_def,
      'THEN round((_pnl->>''net_profit'')::numeric * COALESCE(_share, 0) / 100.0, 2) ELSE 0 END',
      'THEN round(public._after_operating_reserve((_pnl->>''net_profit'')::numeric) * COALESCE(_share, 0) / 100.0, 2) ELSE 0 END');
    IF position('_after_operating_reserve' in _def) = 0 THEN RAISE EXCEPTION 'my_partner_dashboard patch did not apply'; END IF;
    EXECUTE _def;
  END IF;
END $do$;

-- ════════════════════════════════════════════════════════════════════════════
-- 9. Cancelling an expense asks why, and the reason is kept in the audit log.
--    Example from the trial: "كهربا 300" cancelled with one tap and no reason;
--    the log showed "expense.cancel" with nothing else.
--    After: a reason box (5 letters at least) and the log shows the reason.
-- ════════════════════════════════════════════════════════════════════════════
DO $do$
DECLARE _def text;
BEGIN
  _def := replace(pg_get_functiondef('public.review_expense(uuid,text)'::regprocedure), E'\r', '');
  IF position('app.expense_reason' in _def) = 0 THEN
    _def := replace(_def,
      'jsonb_build_object(''status'', _e.status), jsonb_build_object(''status'', _new), NULL, _e.branch_id);',
      'jsonb_build_object(''status'', _e.status), jsonb_build_object(''status'', _new),
    NULLIF(current_setting(''app.expense_reason'', true), ''''), _e.branch_id);');
    IF position('app.expense_reason' in _def) = 0 THEN RAISE EXCEPTION 'review_expense patch did not apply'; END IF;
    EXECUTE _def;
  END IF;
END $do$;

CREATE OR REPLACE FUNCTION public.cancel_expense(_expense_id uuid, _reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF length(trim(COALESCE(_reason, ''))) < 5 THEN RAISE EXCEPTION 'اكتب سبب الإلغاء (5 حروف على الأقل)'; END IF;
  PERFORM set_config('app.expense_reason', trim(_reason), true);
  RETURN public.review_expense(_expense_id, 'cancel');
END $$;
REVOKE ALL ON FUNCTION public.cancel_expense(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_expense(uuid, text) TO authenticated;
