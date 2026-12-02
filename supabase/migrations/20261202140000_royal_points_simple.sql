-- =====================================================================
-- Royal points (owner decision 2026-12-02): the old visit stamps come back, simple.
--   * The owner turns them on or off, and sets one number: every N points = 1 free drink.
--   * Advanced (optional): count per item (default) or per visit, and a daily cap.
--   * Off by default until the owner turns it on. Off = nothing accrues, nothing shows.
--   * Points accrue only on a paid bill linked to a customer (phone or card), never on a
--     partner tab; the free drink itself earns nothing.
--   * Stored in customers.points_balance; every move in customer_points_transactions.
-- One statement per block, so it runs as-is in the Supabase SQL Editor.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.visit_rewards_config(_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('enabled', false, 'visits_per_reward', 10, 'mode', 'item', 'daily_cap', 0)
      || COALESCE((SELECT value FROM public.app_settings WHERE company_id = _company AND key = 'visit_rewards' LIMIT 1), '{}'::jsonb)
$$;

DROP FUNCTION IF EXISTS public.set_visit_rewards(boolean, int);

CREATE OR REPLACE FUNCTION public.set_visit_rewards(_enabled boolean, _visits_per_reward int, _mode text DEFAULT 'item', _daily_cap int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _company uuid := public.current_company_id(); _old jsonb; _new jsonb;
BEGIN
  IF NOT (public.has_permission('loyalty.manage') OR public.has_permission('settings.manage') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF _visits_per_reward IS NULL OR _visits_per_reward < 2 OR _visits_per_reward > 100 THEN
    RAISE EXCEPTION 'الرقم لازم يكون من 2 لـ 100';
  END IF;
  IF COALESCE(_mode, 'item') NOT IN ('item', 'visit') THEN RAISE EXCEPTION 'طريقة العد غير معروفة'; END IF;
  IF COALESCE(_daily_cap, 0) < 0 OR COALESCE(_daily_cap, 0) > 50 THEN RAISE EXCEPTION 'الحد اليومي من 0 لـ 50'; END IF;
  _old := public.visit_rewards_config(_company);
  _new := jsonb_build_object('enabled', COALESCE(_enabled, false), 'visits_per_reward', _visits_per_reward,
                             'mode', COALESCE(_mode, 'item'), 'daily_cap', COALESCE(_daily_cap, 0));
  UPDATE public.app_settings SET value = _new, updated_at = now() WHERE company_id = _company AND key = 'visit_rewards';
  IF NOT FOUND THEN
    INSERT INTO public.app_settings (company_id, key, value) VALUES (_company, 'visit_rewards', _new);
  END IF;
  PERFORM public.log_audit('settings.visit_rewards', 'loyalty', 'app_settings', NULL, _old, _new, NULL, NULL);
  RETURN _new;
END $$;
REVOKE ALL ON FUNCTION public.set_visit_rewards(boolean, int, text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_visit_rewards(boolean, int, text, int) TO authenticated, service_role;

-- How many points a bill earns: items (default) or one per visit day, within the daily cap.
CREATE OR REPLACE FUNCTION public.royal_points_to_earn(_company uuid, _cust uuid, _order uuid, _free boolean)
RETURNS int LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _vr jsonb := public.visit_rewards_config(_company); _today int; _earn int; _cap int;
BEGIN
  SELECT COALESCE(sum(t.points), 0) INTO _today FROM public.customer_points_transactions t
   WHERE t.customer_id = _cust AND t.kind = 'earn'
     AND t.created_at >= public.business_day_start(public.business_today(_company), _company);
  IF COALESCE(_vr->>'mode', 'item') = 'visit' THEN
    _earn := CASE WHEN _today > 0 THEN 0 ELSE 1 END;
  ELSE
    SELECT COALESCE(sum(oi.quantity), 0)::int INTO _earn FROM public.order_items oi
     WHERE oi.order_id = _order AND oi.product_id IS NOT NULL;
    IF _free THEN _earn := _earn - 1; END IF;   -- the free drink earns nothing
  END IF;
  _cap := COALESCE((_vr->>'daily_cap')::int, 0);
  IF _cap > 0 THEN _earn := LEAST(_earn, _cap - _today); END IF;
  RETURN GREATEST(_earn, 0);
END $$;
REVOKE ALL ON FUNCTION public.royal_points_to_earn(uuid, uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.royal_points_to_earn(uuid, uuid, uuid, boolean) TO service_role;

-- The bill earns its points (was: always one stamp per visit day).
DO $patch$
DECLARE
  _sig regprocedure := 'public.create_pos_order(uuid, jsonb, jsonb, order_type, numeric, text, text, text, text, uuid, text, uuid, boolean)'::regprocedure;
  _def text := pg_get_functiondef(_sig);
  _old text := $o$      IF NOT _tab AND NOT EXISTS (
           SELECT 1 FROM public.customer_points_transactions t
            WHERE t.customer_id = _cust AND t.kind = 'earn'
              AND t.created_at >= public.business_day_start(public.business_today(_company), _company)) THEN
        UPDATE public.customers SET points_balance = COALESCE(points_balance, 0) + 1, updated_at = now()
         WHERE id = _cust RETURNING points_balance INTO _stamps;
        INSERT INTO public.customer_points_transactions (company_id, customer_id, order_id, kind, points, balance_after, description, created_by)
        VALUES (_company, _cust, _order, 'earn', 1, _stamps, 'زيارة — فاتورة #' || _number, _profile);
      END IF;$o$;
  _new text := $n$      IF NOT _tab THEN
        _custom_price := public.royal_points_to_earn(_company, _cust, _order, _reward_value > 0);
        IF _custom_price > 0 THEN
          UPDATE public.customers SET points_balance = COALESCE(points_balance, 0) + _custom_price::int, updated_at = now()
           WHERE id = _cust RETURNING points_balance INTO _stamps;
          INSERT INTO public.customer_points_transactions (company_id, customer_id, order_id, kind, points, balance_after, description, created_by)
          VALUES (_company, _cust, _order, 'earn', _custom_price::int, _stamps, 'نقاط رويال — فاتورة #' || _number, _profile);
        END IF;
      END IF;$n$;
BEGIN
  IF position('royal_points_to_earn' IN _def) > 0 THEN RAISE NOTICE 'already patched'; RETURN; END IF;
  IF position(_old IN _def) = 0 THEN RAISE EXCEPTION 'Expected earn block not found in create_pos_order'; END IF;
  EXECUTE replace(_def, _old, _new);
END $patch$;

-- The cashier screens need two owner settings (table names, Royal points) but cashiers can't read
-- app_settings. This hands them just those two values, nothing else.
CREATE OR REPLACE FUNCTION public.pos_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _company uuid := public.current_company_id();
BEGIN
  IF NOT (public.has_permission('pos.view') OR public.has_permission('settings.view') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN jsonb_build_object(
    'floor_tables', (SELECT value FROM public.app_settings WHERE company_id = _company AND key = 'floor_tables' AND branch_id IS NULL LIMIT 1),
    'visit_rewards', public.visit_rewards_config(_company));
END $$;
REVOKE ALL ON FUNCTION public.pos_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_settings() TO authenticated;
