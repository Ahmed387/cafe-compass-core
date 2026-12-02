-- 2026-12-02 (Ahmed): two partner fixes from the full user trial.
--
-- 1) First month. A capital contribution used to count from the 1st of the NEXT month, so
--    partners added in the company's first month had 0% that month and the payout was
--    blocked ("shares must total 100%"). Now capital put in during the company's first
--    capital month (the founding month) counts from the 1st of that month. Later
--    contributions keep the old rule (from the 1st of the next month).
--
-- 2) What a partner sees. The owner turns each area on or off for the Partner role
--    (sales, profit, other partners, expenses, treasury, salaries, shifts). Under
--    "advanced" the owner can override one partner. Enforced in the database through
--    has_permission(), so a partner cannot reach hidden numbers from outside the app.

-- ---------------------------------------------------------------- 1) first month
CREATE OR REPLACE FUNCTION public._capital_effective_from(_company uuid, _date date)
RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _founding date; _month date := date_trunc('month', _date)::date;
BEGIN
  SELECT min(date_trunc('month', c.contribution_date))::date INTO _founding
    FROM public.partner_capital_contributions c
   WHERE c.company_id = _company AND c.kind = 'capital' AND c.status = 'active';
  IF _founding IS NULL OR _month <= _founding THEN
    RETURN _month;                                   -- founding month: counts from its 1st
  END IF;
  RETURN (_month + interval '1 month')::date;        -- later capital: from next month
END $function$;
REVOKE EXECUTE ON FUNCTION public._capital_effective_from(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_contribution_effective_from()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.effective_from IS NULL THEN
    NEW.effective_from := CASE WHEN NEW.kind = 'capital'
      THEN public._capital_effective_from(NEW.company_id, NEW.contribution_date)
      ELSE NEW.contribution_date END;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.preview_partner_contribution(_partner_id uuid, _amount numeric, _kind text DEFAULT 'capital'::text, _contribution_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _company uuid := public.current_company_id(); _date date; _eff date; _rows jsonb;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the Super Admin can edit partner capital'; END IF;
  IF _kind NOT IN ('capital', 'loan') THEN RAISE EXCEPTION 'Choose capital or loan'; END IF;
  _date := COALESCE(_contribution_date, public.business_today(_company));
  _eff := CASE WHEN _kind = 'capital' THEN public._capital_effective_from(_company, _date) ELSE _date END;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('partner_id', p.id, 'name', p.name,
           'old_pct', COALESCE(o.pct, 0), 'new_pct', COALESCE(n.pct, 0)) ORDER BY COALESCE(n.pct, 0) DESC, p.name), '[]'::jsonb)
    INTO _rows
    FROM public.partners p
    LEFT JOIN public._partner_shares_at(_company, CASE WHEN _kind = 'capital' THEN _eff - 1 ELSE _date END) o ON o.partner_id = p.id
    LEFT JOIN (
      SELECT * FROM public._capital_shares(_company, _eff, _partner_id, COALESCE(_amount, 0)) WHERE _kind = 'capital'
      UNION ALL
      SELECT * FROM public._partner_shares_at(_company, _date) WHERE _kind = 'loan'
    ) n ON n.partner_id = p.id
   WHERE p.company_id = _company AND p.status = 'active';

  RETURN jsonb_build_object('kind', _kind, 'contribution_date', _date, 'effective_from', _eff,
    'old_until', _eff - 1, 'partners', _rows);
END $function$;

-- Capital already recorded in a company's founding month (and no payout yet) moves to the
-- 1st of that month, so partners added before this fix are not left at 0%.
UPDATE public.partner_capital_contributions c
   SET effective_from = f.founding
  FROM (SELECT company_id, min(date_trunc('month', contribution_date))::date AS founding
          FROM public.partner_capital_contributions
         WHERE kind = 'capital' AND status = 'active'
         GROUP BY company_id) f
 WHERE c.company_id = f.company_id AND c.kind = 'capital' AND c.status = 'active'
   AND date_trunc('month', c.contribution_date)::date = f.founding
   AND c.effective_from > f.founding
   AND NOT EXISTS (SELECT 1 FROM public.profit_distributions d WHERE d.company_id = c.company_id);

DO $$ DECLARE _c uuid; BEGIN
  FOR _c IN SELECT id FROM public.companies LOOP PERFORM public.apply_partner_shares(_c); END LOOP;
END $$;

-- ---------------------------------------------------------------- 2) what a partner sees
CREATE TABLE IF NOT EXISTS public.user_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  permission_key text NOT NULL,
  allowed boolean NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, permission_key)
);
ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS upo_select ON public.user_permission_overrides;
CREATE POLICY upo_select ON public.user_permission_overrides FOR SELECT TO authenticated
USING (company_id = public.current_company_id() AND (profile_id = public.current_profile_id() OR public.is_super_admin()));
REVOKE INSERT, UPDATE, DELETE ON public.user_permission_overrides FROM anon, authenticated;
GRANT SELECT ON public.user_permission_overrides TO authenticated;

-- A per-account override wins over the account's roles.
CREATE OR REPLACE FUNCTION public.has_permission(_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT o.allowed FROM public.user_permission_overrides o
       JOIN public.user_profiles up ON up.id = o.profile_id
      WHERE up.auth_user_id = auth.uid() AND up.is_active AND o.permission_key = _key
      LIMIT 1),
    EXISTS (
      SELECT 1
      FROM public.user_profiles up
      JOIN public.user_roles ur ON ur.user_id = up.id
      JOIN public.role_permissions rp ON rp.role_id = ur.role_id
      JOIN public.permissions p ON p.id = rp.permission_id
      WHERE up.auth_user_id = auth.uid() AND up.is_active AND p.key = _key
    ))
$function$;

-- The switches on the owner's card and the permissions each one controls.
CREATE OR REPLACE FUNCTION public._partner_visibility_map()
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $function$
  SELECT '{
    "sales":    ["reports.sales", "analytics.view"],
    "profit":   ["reports.profit"],
    "others":   ["partners.view", "partners.view_profit"],
    "expenses": ["expenses.view"],
    "treasury": ["treasury.view"],
    "payroll":  ["payroll.view"],
    "shifts":   ["shifts.view"]
  }'::jsonb
$function$;

CREATE OR REPLACE FUNCTION public.get_partner_visibility()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _co uuid := public.current_company_id(); _role uuid; _switches jsonb; _partners jsonb;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the owner can change what partners see'; END IF;
  SELECT id INTO _role FROM public.roles WHERE name = 'Partner' LIMIT 1;

  SELECT jsonb_object_agg(m.key, NOT EXISTS (
           SELECT 1 FROM jsonb_array_elements_text(m.value) k
            WHERE NOT EXISTS (SELECT 1 FROM public.role_permissions rp JOIN public.permissions p ON p.id = rp.permission_id
                               WHERE rp.role_id = _role AND p.key = k)))
    INTO _switches FROM jsonb_each(public._partner_visibility_map()) m;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('partner_id', pa.id, 'name', pa.name, 'linked', pa.user_id IS NOT NULL,
           'overrides', COALESCE((
             SELECT jsonb_object_agg(m.key, o.allowed)
               FROM jsonb_each(public._partner_visibility_map()) m
               JOIN public.user_permission_overrides o
                 ON o.profile_id = pa.user_id AND o.permission_key = m.value->>0), '{}'::jsonb))
           ORDER BY pa.name), '[]'::jsonb)
    INTO _partners
    FROM public.partners pa WHERE pa.company_id = _co AND pa.status = 'active';

  RETURN jsonb_build_object('switches', COALESCE(_switches, '{}'::jsonb), 'partners', _partners);
END $function$;

-- _partner_id NULL: the switch for every partner. Otherwise one partner: _on true/false
-- overrides, _on NULL goes back to the switch for every partner.
CREATE OR REPLACE FUNCTION public.set_partner_visibility(_key text, _on boolean, _partner_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _co uuid := public.current_company_id(); _me uuid := public.current_profile_id();
  _perms jsonb := public._partner_visibility_map()->_key; _role uuid; _user uuid; _name text;
BEGIN
  IF _me IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the owner can change what partners see'; END IF;
  IF _perms IS NULL THEN RAISE EXCEPTION 'Unknown setting'; END IF;

  IF _partner_id IS NULL THEN
    IF _on IS NULL THEN RAISE EXCEPTION 'Choose on or off'; END IF;
    SELECT id INTO _role FROM public.roles WHERE name = 'Partner' LIMIT 1;
    IF _role IS NULL THEN RAISE EXCEPTION 'Partner role not found'; END IF;
    IF _on THEN
      INSERT INTO public.role_permissions (role_id, permission_id)
      SELECT _role, p.id FROM public.permissions p
       WHERE p.key IN (SELECT jsonb_array_elements_text(_perms))
         AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = _role AND x.permission_id = p.id);
    ELSE
      DELETE FROM public.role_permissions rp USING public.permissions p
       WHERE rp.role_id = _role AND rp.permission_id = p.id
         AND p.key IN (SELECT jsonb_array_elements_text(_perms));
    END IF;
  ELSE
    SELECT user_id, name INTO _user, _name FROM public.partners WHERE id = _partner_id AND company_id = _co;
    IF _name IS NULL THEN RAISE EXCEPTION 'Partner not found'; END IF;
    IF _user IS NULL THEN RAISE EXCEPTION 'اربط الشريك بحساب دخول الأول / Link the partner to a login first'; END IF;
    IF _on IS NULL THEN
      DELETE FROM public.user_permission_overrides
       WHERE profile_id = _user AND permission_key IN (SELECT jsonb_array_elements_text(_perms));
    ELSE
      INSERT INTO public.user_permission_overrides (company_id, profile_id, permission_key, allowed, updated_by)
      SELECT _co, _user, k, _on, _me FROM jsonb_array_elements_text(_perms) k
      ON CONFLICT (profile_id, permission_key)
      DO UPDATE SET allowed = EXCLUDED.allowed, updated_by = EXCLUDED.updated_by, updated_at = now();
    END IF;
  END IF;

  PERFORM public.log_audit('partner.visibility', 'partners', 'partners', _partner_id, NULL,
    jsonb_build_object('setting', _key, 'on', _on, 'partner', _name), NULL, NULL);
END $function$;

REVOKE EXECUTE ON FUNCTION public.get_partner_visibility() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_partner_visibility(text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_partner_visibility() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_partner_visibility(text, boolean, uuid) TO authenticated;

-- Defaults (Ahmed approved): partners see sales, profit and expenses, plus their own
-- account always. Other partners' numbers, salaries, shifts and the treasury are off.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
 WHERE r.name = 'Partner'
   AND p.key IN ('reports.sales', 'analytics.view', 'reports.profit', 'expenses.view')
   AND NOT EXISTS (SELECT 1 FROM public.role_permissions x WHERE x.role_id = r.id AND x.permission_id = p.id);
DELETE FROM public.role_permissions rp USING public.roles r, public.permissions p
 WHERE rp.role_id = r.id AND rp.permission_id = p.id AND r.name = 'Partner'
   AND p.key IN ('partners.view', 'partners.view_profit', 'payroll.view', 'shifts.view', 'treasury.view');

-- With "other partners" off, the profit pages show the partner's own line only: past payouts
-- and partner bills used to list every partner's amount and balance.
DO $do$
DECLARE _def text; _new text; _own text :=
  '(public.is_super_admin() OR public.has_permission(''partners.view'') OR p.id = public.current_partner_id())';
BEGIN
  _def := pg_get_functiondef('public.payout_history(integer)'::regprocedure);
  IF position('current_partner_id' in _def) > 0 THEN RETURN; END IF;  -- already applied
  _new := replace(_def, 'WHERE l.distribution_id = d.id), ''[]''::jsonb) AS lines',
    'WHERE l.distribution_id = d.id AND ' || replace(_own, 'p.id', 'l.partner_id') || '), ''[]''::jsonb) AS lines');
  IF _new = _def THEN RAISE EXCEPTION 'payout_history changed; patch by hand'; END IF;
  EXECUTE _new;

  _def := pg_get_functiondef('public.partner_tabs_due()'::regprocedure);
  _new := replace(_def, 'WHERE p.company_id = _co), ''[]''::jsonb)',
    'WHERE p.company_id = _co AND ' || _own || '), ''[]''::jsonb)');
  _new := replace(_new, 'WHERE s.company_id = _co AND s.batch_id IS NOT NULL',
    'WHERE s.company_id = _co AND s.batch_id IS NOT NULL AND ' || _own);
  IF _new = _def OR position('s.batch_id IS NOT NULL AND' in _new) = 0 THEN
    RAISE EXCEPTION 'partner_tabs_due changed; patch by hand';
  END IF;
  EXECUTE _new;
END $do$;
