-- One store per branch (Ahmed, 2026-11-28).
-- Before: every sale had to be covered by the bar's own stock, and stock only reached the bar
-- through a transfer from the main store. No transfer was ever made, so the bar was negative for
-- 67 items and cashiers used the stock-check bypass on almost every order.
-- Now (default) a branch has one store: a sale is checked against, and taken from, the branch's
-- total stock. The bar/main split is kept as a setting: app_settings key 'inventory_mode'
-- {"single_location": false} switches back to the old behaviour. Only the Super Admin can change it.
-- No stock quantities are changed by this file. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.stock_single_location(_branch_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE((SELECT (s.value->>'single_location')::boolean
                     FROM public.app_settings s JOIN public.branches b ON b.company_id = s.company_id
                    WHERE b.id = _branch_id AND s.branch_id IS NULL AND s.key = 'inventory_mode'
                      AND jsonb_typeof(s.value->'single_location') = 'boolean'
                    LIMIT 1), true)
$function$;
REVOKE EXECUTE ON FUNCTION public.stock_single_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_single_location(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_stock_single_location(_single boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _company uuid := public.current_company_id();
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the Super Admin can change the stock mode'; END IF;
  IF _single IS NULL THEN RAISE EXCEPTION 'Choose a stock mode'; END IF;
  UPDATE public.app_settings SET value = jsonb_build_object('single_location', _single), updated_at = now()
   WHERE company_id = _company AND branch_id IS NULL AND key = 'inventory_mode';
  IF NOT FOUND THEN
    INSERT INTO public.app_settings (company_id, branch_id, scope, key, value)
    VALUES (_company, NULL, 'company', 'inventory_mode', jsonb_build_object('single_location', _single));
  END IF;
  PERFORM public.log_audit('settings.inventory_mode', 'inventory', 'app_settings', NULL, NULL,
    jsonb_build_object('single_location', _single), NULL, NULL);
  RETURN _single;
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_stock_single_location(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_stock_single_location(boolean) TO authenticated, service_role;

-- Keep this key for the Super Admin, like 'pos_discount'.
CREATE OR REPLACE FUNCTION public.trg_app_settings_owner_keys()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF (CASE WHEN TG_OP = 'DELETE' THEN OLD.key ELSE NEW.key END) IN ('pos_discount', 'inventory_mode')
     OR (TG_OP = 'UPDATE' AND OLD.key IN ('pos_discount', 'inventory_mode')) THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'Only the Super Admin can change this setting';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $function$;

-- Sales check: the whole branch stock in one-store mode.
CREATE OR REPLACE FUNCTION public.check_order_stock(_branch_id uuid, _items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _item jsonb; _mod jsonb; _r record; _needed jsonb := '{}'::jsonb; _key text; _bar numeric; _main numeric;
  _pid uuid; _pname text; _override boolean;
  _single boolean := public.stock_single_location(_branch_id);
BEGIN
  _override := EXISTS (SELECT 1 FROM public.stock_overrides o
    WHERE o.profile_id = public.current_profile_id() AND o.branch_id = _branch_id AND o.expires_at > now());
  FOR _item IN SELECT * FROM jsonb_array_elements(COALESCE(_items, '[]'::jsonb)) LOOP
    _pid := NULLIF(_item->>'product_id', '')::uuid;
    IF _pid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.product_recipes pr WHERE pr.product_id = _pid)
       AND NOT EXISTS (SELECT 1 FROM public.products px WHERE px.id = _pid AND NOT px.track_stock) THEN
      SELECT COALESCE(p.name_ar, p.name) INTO _pname FROM public.products p WHERE p.id = _pid;
      RAISE EXCEPTION 'RECIPE_MISSING: % — هذا المنتج بدون وصفة مخزنية، يرجى إضافة الوصفة أولاً من صفحة المخزون', COALESCE(_pname, '');
    END IF;
    CONTINUE WHEN _override;
    FOR _r IN
      SELECT pr.item_id, pr.quantity * COALESCE((_item->>'quantity')::numeric, 0) AS need
        FROM public.product_recipes pr
       WHERE pr.product_id = _pid AND (pr.size_id IS NULL OR pr.size_id = NULLIF(_item->>'size_id', '')::uuid)
    LOOP
      _key := _r.item_id::text;
      _needed := jsonb_set(_needed, ARRAY[_key], to_jsonb(COALESCE((_needed->>_key)::numeric, 0) + _r.need), true);
    END LOOP;
    IF _item ? 'modifiers' THEN
      FOR _mod IN SELECT * FROM jsonb_array_elements(_item->'modifiers') LOOP
        FOR _r IN
          SELECT mr.item_id, mr.quantity * COALESCE((_item->>'quantity')::numeric, 0) AS need
            FROM public.modifier_option_recipes mr WHERE mr.option_id = NULLIF(_mod->>'option_id', '')::uuid
        LOOP
          _key := _r.item_id::text;
          _needed := jsonb_set(_needed, ARRAY[_key], to_jsonb(COALESCE((_needed->>_key)::numeric, 0) + _r.need), true);
        END LOOP;
      END LOOP;
    END IF;
  END LOOP;
  IF _override THEN RETURN; END IF;
  FOR _r IN SELECT key::uuid AS item_id, value::numeric AS need FROM jsonb_each_text(_needed) LOOP
    SELECT COALESCE(bs.bar_quantity, 0), COALESCE(bs.quantity - bs.bar_quantity, 0) INTO _bar, _main
      FROM public.branch_stock bs WHERE bs.item_id = _r.item_id AND bs.branch_id = _branch_id;
    IF _single THEN
      -- One store for the branch: the whole branch stock covers a sale.
      IF COALESCE(_bar, 0) + COALESCE(_main, 0) < round(_r.need, 4) THEN
        RAISE EXCEPTION 'رصيد "%" في الفرع مش كفاية (المتاح: %). سجّل مشتريات أو اعمل جرد.',
          (SELECT COALESCE(name_ar, name) FROM public.inventory_items WHERE id = _r.item_id),
          round(COALESCE(_bar, 0) + COALESCE(_main, 0), 3);
      END IF;
      CONTINUE;
    END IF;
    IF COALESCE(_bar, 0) < round(_r.need, 4) THEN
      RAISE EXCEPTION 'رصيد البار من "%" مش كفاية (البار: %، المخزن الرئيسي: %). حوّل من المخزن الأول.',
        (SELECT COALESCE(name_ar, name) FROM public.inventory_items WHERE id = _r.item_id), round(COALESCE(_bar, 0), 3), round(COALESCE(_main, 0), 3);
    END IF;
  END LOOP;
END $function$;

-- Sales take from the branch store (not the bar) in one-store mode.
CREATE OR REPLACE FUNCTION public.apply_stock_movement(_branch_id uuid, _item_id uuid, _type stock_movement_type, _qty numeric, _unit_cost numeric DEFAULT NULL::numeric, _reason text DEFAULT NULL::text, _reference_type text DEFAULT NULL::text, _reference_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _company uuid; _profile uuid := public.current_profile_id(); _bal numeric; _bar numeric; _cost numeric;
  _mv uuid; _min numeric; _barmin numeric; _name text; _recent boolean; _override boolean;
  _loc text := CASE WHEN _type IN ('sale_consumption', 'sale_return') AND NOT public.stock_single_location(_branch_id)
                    THEN 'bar' ELSE 'main' END;
BEGIN
  SELECT i.company_id, COALESCE(_unit_cost, i.cost_per_unit), i.min_qty, i.bar_min_qty, COALESCE(i.name_ar, i.name)
    INTO _company, _cost, _min, _barmin, _name
    FROM public.inventory_items i WHERE i.id = _item_id;
  IF _company IS NULL THEN RAISE EXCEPTION 'Inventory item not found'; END IF;

  INSERT INTO public.branch_stock (item_id, branch_id, quantity, bar_quantity)
  VALUES (_item_id, _branch_id, _qty, CASE WHEN _loc = 'bar' THEN _qty ELSE 0 END)
  ON CONFLICT (item_id, branch_id) DO UPDATE SET
    quantity = public.branch_stock.quantity + _qty,
    bar_quantity = CASE WHEN _loc = 'bar' THEN public.branch_stock.bar_quantity + _qty
                        ELSE LEAST(public.branch_stock.bar_quantity, public.branch_stock.quantity + _qty) END,
    updated_at = now()
  RETURNING quantity, bar_quantity INTO _bal, _bar;

  _override := _type = 'sale_consumption' AND EXISTS (
    SELECT 1 FROM public.stock_overrides o
     WHERE o.profile_id = _profile AND o.branch_id = _branch_id AND o.expires_at > now());

  IF _bal < 0 AND NOT _override THEN
    RAISE EXCEPTION 'Not enough stock available for %', _name;
  END IF;
  -- The bar itself must cover a sale. Main-warehouse stock has to be transferred first.
  IF _loc = 'bar' AND _qty < 0 AND _bar < 0 AND NOT _override THEN
    RAISE EXCEPTION 'رصيد البار من "%" مش كفاية (البار: %، المخزن الرئيسي: %). حوّل من المخزن الأول.',
      _name, round(_bar - _qty, 3), round(_bal - _bar, 3);
  END IF;

  INSERT INTO public.stock_movements (company_id, branch_id, item_id, movement_type, quantity, unit_cost,
    balance_after, reference_type, reference_id, reason, created_by, location)
  VALUES (_company, _branch_id, _item_id, _type, _qty, COALESCE(_cost, 0),
    _bal, _reference_type, _reference_id, _reason, _profile, _loc)
  RETURNING id INTO _mv;

  -- Negative bar after an override: always alert, the count is now wrong until a transfer.
  IF _loc = 'bar' AND _bar < 0 THEN
    INSERT INTO public.notifications (company_id, branch_id, required_permission, type, severity, title, body, data)
    VALUES (_company, _branch_id, 'inventory.view', 'inventory.bar_negative', 'critical',
      'البار بالسالب: ' || _name,
      'اتباع بتجاوز للمخزون والبار بقى ' || round(_bar, 3)::text || '. اعمل تحويل من المخزن الرئيسي.',
      jsonb_build_object('item_id', _item_id, 'bar_quantity', _bar, 'quantity', _bal, 'movement_id', _mv));
  ELSIF _qty < 0 AND (_bal <= _min OR (_loc = 'bar' AND _bar <= _barmin)) THEN
    SELECT EXISTS (SELECT 1 FROM public.notifications n
      WHERE n.company_id = _company AND n.type = 'inventory.low_stock'
        AND COALESCE(n.branch_id, _branch_id) = _branch_id
        AND (n.data->>'item_id')::uuid = _item_id
        AND (n.read_at IS NULL OR n.created_at > now() - interval '6 hours')) INTO _recent;
    IF NOT _recent THEN
      INSERT INTO public.notifications (company_id, branch_id, required_permission, type, severity, title, body, data)
      VALUES (_company, _branch_id, 'inventory.view', 'inventory.low_stock', 'warning',
        CASE WHEN _loc = 'bar' AND _bar <= _barmin THEN 'اطلب من المخزن الرئيسي: ' ELSE 'المخزون قرب يخلص: ' END || _name,
        'البار: ' || round(_bar, 3)::text || ' / الإجمالي: ' || round(_bal, 3)::text,
        jsonb_build_object('item_id', _item_id, 'quantity', _bal, 'bar_quantity', _bar, 'min_qty', _min, 'bar_min_qty', _barmin));
    END IF;
  END IF;
  RETURN _mv;
END $function$;
