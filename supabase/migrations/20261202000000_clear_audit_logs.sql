-- "Clear the audit log" button (Ahmed, 2026-12-02): the super admin can empty
-- the whole audit log from the Audit page. Rows are append-only, so the function
-- opens the same bypass the test-shift reset uses, only inside its own call.
CREATE OR REPLACE FUNCTION public.clear_audit_logs()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _n integer;
BEGIN
  IF public.current_profile_id() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Super Admin only'; END IF;
  PERFORM set_config('app.allow_test_reset', 'on', true);
  DELETE FROM public.audit_logs WHERE company_id = public.current_company_id();
  GET DIAGNOSTICS _n = ROW_COUNT;
  PERFORM set_config('app.allow_test_reset', 'off', true);
  RETURN _n;
END $function$;
REVOKE EXECUTE ON FUNCTION public.clear_audit_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_audit_logs() TO authenticated;
