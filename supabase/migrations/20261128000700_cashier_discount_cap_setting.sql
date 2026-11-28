-- Cashier discount cap: the owner sets it, default 20% (Ahmed, 2026-11-28).
-- Before: pos_cashier_max_discount_pct() always returned 20.
-- Now it reads app_settings key 'pos_discount' {"cashier_max_pct": n} for the company, falling back
-- to 20. Only the Super Admin can change it (set_cashier_max_discount_pct, or a direct write is
-- refused for anyone else, even with settings.manage). Managers and the Super Admin are not capped,
-- as before. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.pos_cashier_max_discount_pct()
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT LEAST(GREATEST((s.value->>'cashier_max_pct')::numeric, 0), 100)
       FROM public.app_settings s
      WHERE s.company_id = public.current_company_id() AND s.branch_id IS NULL AND s.key = 'pos_discount'
        AND jsonb_typeof(s.value->'cashier_max_pct') = 'number'
      LIMIT 1),
    20::numeric);
$function$;
REVOKE EXECUTE ON FUNCTION public.pos_cashier_max_discount_pct() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_cashier_max_discount_pct() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_cashier_max_discount_pct(_pct numeric)
RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _company uuid := public.current_company_id(); _old numeric;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the Super Admin can change the cashier discount limit'; END IF;
  IF _pct IS NULL OR _pct < 0 OR _pct > 100 THEN RAISE EXCEPTION 'The cashier discount limit must be between 0 and 100'; END IF;
  _pct := round(_pct, 2);
  _old := public.pos_cashier_max_discount_pct();
  UPDATE public.app_settings SET value = jsonb_build_object('cashier_max_pct', _pct), updated_at = now()
   WHERE company_id = _company AND branch_id IS NULL AND key = 'pos_discount';
  IF NOT FOUND THEN
    INSERT INTO public.app_settings (company_id, branch_id, scope, key, value)
    VALUES (_company, NULL, 'company', 'pos_discount', jsonb_build_object('cashier_max_pct', _pct));
  END IF;
  PERFORM public.log_audit('settings.cashier_discount_cap', 'settings', 'app_settings', NULL,
    jsonb_build_object('cashier_max_pct', _old), jsonb_build_object('cashier_max_pct', _pct), NULL, NULL);
  RETURN _pct;
END $function$;
REVOKE EXECUTE ON FUNCTION public.set_cashier_max_discount_pct(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_cashier_max_discount_pct(numeric) TO authenticated, service_role;

-- settings.manage can write app_settings directly; keep this one key for the Super Admin only.
CREATE OR REPLACE FUNCTION public.trg_app_settings_owner_keys()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF (CASE WHEN TG_OP = 'DELETE' THEN OLD.key ELSE NEW.key END) = 'pos_discount'
     OR (TG_OP = 'UPDATE' AND OLD.key = 'pos_discount') THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'Only the Super Admin can change the cashier discount limit';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $function$;
REVOKE EXECUTE ON FUNCTION public.trg_app_settings_owner_keys() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS t_app_settings_owner_keys ON public.app_settings;
CREATE TRIGGER t_app_settings_owner_keys BEFORE INSERT OR UPDATE OR DELETE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_settings_owner_keys();
