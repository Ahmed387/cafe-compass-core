-- 2026-12-02 (Ahmed): opening quantities for existing raw materials, and the
-- Partner role sees sales and profit/loss.

-- Opening quantity per item, recorded at its cost as an "opening_balance"
-- adjustment: adds stock and value only, never cash or expenses. When the
-- owner types a cost and the item has no stock yet, that cost becomes the
-- item's cost, so weighted average costing starts from it.
CREATE OR REPLACE FUNCTION public.set_opening_stock(_branch_id uuid, _items jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _co uuid := public.current_company_id(); _row jsonb; _item uuid; _qty numeric; _cost numeric;
  _n int := 0; _value numeric := 0; _have numeric;
BEGIN
  IF public.current_profile_id() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT (public.is_super_admin() OR public.has_permission('inventory.adjust')) THEN
    RAISE EXCEPTION 'غير مصرح لك بتسجيل الرصيد الافتتاحي';
  END IF;
  IF _branch_id IS NULL OR NOT public.can_access_branch(_branch_id) THEN RAISE EXCEPTION 'Not authorized for this branch'; END IF;
  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'Invalid payload'; END IF;

  FOR _row IN SELECT * FROM jsonb_array_elements(_items) LOOP
    _item := (_row->>'item_id')::uuid;
    _qty := COALESCE((_row->>'qty')::numeric, 0);
    IF _qty <= 0 THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.inventory_items WHERE id = _item AND company_id = _co) THEN
      RAISE EXCEPTION 'Item not found';
    END IF;
    SELECT COALESCE((_row->>'unit_cost')::numeric, cost_per_unit, 0) INTO _cost FROM public.inventory_items WHERE id = _item;
    IF _cost < 0 THEN RAISE EXCEPTION 'Cost cannot be negative'; END IF;
    SELECT COALESCE(quantity, 0) INTO _have FROM public.branch_stock WHERE item_id = _item AND branch_id = _branch_id;
    IF COALESCE(_have, 0) <= 0 AND _cost > 0 THEN
      UPDATE public.inventory_items SET cost_per_unit = _cost WHERE id = _item;
    END IF;
    PERFORM public.apply_stock_movement(_branch_id, _item, 'adjustment', _qty, _cost,
      'الرصيد الافتتاحي', 'opening_balance', NULL);
    _n := _n + 1;
    _value := _value + _qty * _cost;
  END LOOP;

  PERFORM public.log_audit('inventory.opening_stock', 'inventory', 'branch_stock', _branch_id, NULL,
    jsonb_build_object('items', _n, 'value', round(_value, 2)), NULL, _branch_id);
  RETURN jsonb_build_object('items', _n, 'value', round(_value, 2));
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_opening_stock(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_opening_stock(uuid, jsonb) TO authenticated;

-- Partner: sales, profit/loss, partners' shares, analytics, expenses, treasury (view only).
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
 WHERE r.name = 'Partner'
   AND p.key IN ('reports.sales','reports.profit','partners.view','partners.view_profit','analytics.view','expenses.view','treasury.view')
   AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = r.id AND x.permission_id = p.id);
