-- Phase 1 security lockdown (audit of 2026-11-28).
--
-- 1. Internal money and stock writers can no longer be called straight from the API.
--    They stay usable from the database functions behind every screen (those run as
--    their owner), so no feature changes.
-- 2. partner_balances only shows a partner's money to people allowed to see it, and
--    the balance column works again (it was refused for everyone).
-- 3. A login that nobody created can no longer attach itself to the company.
-- 4. Nobody can take over the owner account by copying the owner's email.
-- 5. Staff penalties are visible to managers, payroll and the person penalised only.

-- 1. ---------------------------------------------------------------------------
DO $$
DECLARE _f regprocedure;
BEGIN
  FOR _f IN
    SELECT p.oid::regprocedure
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('post_cash_txn', 'apply_stock_movement', '_partner_ledger_capital', 'partner_balance')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', _f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', _f);
  END LOOP;
END $$;

-- 2. ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_view_partner_money(_partner_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.partners p
    WHERE p.id = _partner_id
      AND p.company_id = public.current_company_id()
      AND (public.is_super_admin()
           OR public.has_permission('partners.view_profit')
           OR p.user_id = public.current_profile_id())
  )
$$;

CREATE OR REPLACE FUNCTION public.visible_partner_balance(_partner_id uuid)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.can_view_partner_money(_partner_id) THEN public.partner_balance(_partner_id) END
$$;

CREATE OR REPLACE FUNCTION public.visible_partner_capital(_partner_id uuid)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN public.can_view_partner_money(_partner_id) THEN public._partner_ledger_capital(_partner_id) END
$$;

-- security_invoker: rows follow the partners RLS policy of whoever reads the view.
CREATE OR REPLACE VIEW public.partner_balances WITH (security_invoker = true) AS
SELECT p.id AS partner_id,
       p.company_id,
       p.name,
       public.visible_partner_balance(p.id) AS balance,
       public.visible_partner_capital(p.id) AS capital
FROM public.partners p;

REVOKE ALL ON public.partner_balances FROM PUBLIC, anon;
GRANT SELECT ON public.partner_balances TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.can_view_partner_money(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.visible_partner_balance(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.visible_partner_capital(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_partner_money(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.visible_partner_balance(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.visible_partner_capital(uuid) TO authenticated, service_role;

-- 3. ---------------------------------------------------------------------------
-- Only the very first account (before any Super Admin exists) may set itself up.
-- Everyone else is created from the Users screen, which makes the profile directly.
CREATE OR REPLACE FUNCTION public.bootstrap_current_user(_first_name text DEFAULT NULL::text, _last_name text DEFAULT NULL::text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _company uuid;
  _profile uuid;
  _role uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT id INTO _profile FROM public.user_profiles WHERE auth_user_id = _uid;
  IF _profile IS NOT NULL THEN RETURN _profile; END IF;

  SELECT id INTO _company FROM public.companies WHERE is_active ORDER BY created_at LIMIT 1;
  IF _company IS NULL THEN RAISE EXCEPTION 'No company configured'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
    WHERE r.company_id = _company AND r.key = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'هذا الحساب غير مسجل في النظام. اطلب من المدير يضيفك / This account is not set up. Ask an administrator to add you.'
      USING ERRCODE = '42501';
  END IF;

  SELECT email INTO _email FROM auth.users WHERE id = _uid;

  INSERT INTO public.user_profiles (auth_user_id, company_id, first_name, last_name, display_name, email)
  VALUES (_uid, _company, COALESCE(NULLIF(_first_name,''), split_part(_email,'@',1)), _last_name,
          NULLIF(TRIM(COALESCE(_first_name,'') || ' ' || COALESCE(_last_name,'')), ''), _email)
  RETURNING id INTO _profile;

  SELECT id INTO _role FROM public.roles WHERE company_id = _company AND key = 'super_admin';
  IF _role IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id) VALUES (_profile, _role);
    INSERT INTO public.user_branches (user_id, branch_id, is_default)
    SELECT _profile, b.id, row_number() OVER (ORDER BY b.created_at) = 1
    FROM public.branches b WHERE b.company_id = _company;
  END IF;

  INSERT INTO public.audit_logs (company_id, user_id, action, module, entity_type, entity_id)
  VALUES (_company, _profile, 'user.bootstrap_super_admin', 'users', 'user_profiles', _profile);

  RETURN _profile;
END $function$;

-- 4. ---------------------------------------------------------------------------
-- The owner is the profile whose login account AND profile both carry the owner email.
-- Login emails are unique in auth.users, so copying the email onto a profile is not enough.
CREATE OR REPLACE FUNCTION public.is_root_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    JOIN auth.users u ON u.id = up.auth_user_id
    WHERE up.auth_user_id = auth.uid()
      AND up.is_active
      AND lower(up.email) = 'assemsalah19@icloud.com'
      AND lower(u.email) = 'assemsalah19@icloud.com'
  )
$$;

CREATE OR REPLACE FUNCTION public.guard_root_profile()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND lower(OLD.email) = 'assemsalah19@icloud.com' THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'لا يمكن حذف المالك الأساسي / Root Super Admin cannot be deleted'; END IF;
    IF NOT NEW.is_active OR lower(NEW.email) <> lower(OLD.email) OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      RAISE EXCEPTION 'لا يمكن تعطيل أو تغيير المالك الأساسي / Root Super Admin is immutable';
    END IF;
  END IF;
  -- No other profile may take the owner email.
  IF TG_OP IN ('INSERT', 'UPDATE') AND lower(NEW.email) = 'assemsalah19@icloud.com'
     AND (TG_OP = 'INSERT' OR lower(COALESCE(OLD.email, '')) <> 'assemsalah19@icloud.com')
     AND EXISTS (SELECT 1 FROM public.user_profiles WHERE lower(email) = 'assemsalah19@icloud.com' AND id <> NEW.id) THEN
    RAISE EXCEPTION 'هذا الإيميل خاص بالمالك الأساسي / This email belongs to the owner account';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $function$;

DROP TRIGGER IF EXISTS trg_guard_root_profile ON public.user_profiles;
CREATE TRIGGER trg_guard_root_profile
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_root_profile();

-- One profile per email (case-insensitive). HR-only staff have no email and are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_email_lower_key
  ON public.user_profiles (lower(email)) WHERE email IS NOT NULL;

-- 5. ---------------------------------------------------------------------------
DROP POLICY IF EXISTS staff_penalties_select ON public.staff_penalties;
CREATE POLICY staff_penalties_select ON public.staff_penalties
  FOR SELECT TO authenticated
  USING (
    company_id = public.current_company_id()
    AND (public.is_super_admin()
         OR public.has_permission('payroll.view')
         OR public.has_permission('shifts.adjust_cash')
         OR staff_id = public.current_profile_id())
  );
