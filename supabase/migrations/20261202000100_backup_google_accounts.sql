-- Backups on Google Drive (Ahmed, 2026-12-02): the super admin links one or
-- more Google accounts from Settings. Each night the backup goes to the first
-- linked account that has room; when none does (or none is linked) it falls
-- back to the private `backups` Storage bucket. Copies older than 5 days are
-- deleted. Refresh tokens are readable by the service role only.
CREATE TABLE IF NOT EXISTS public.backup_google_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  email text NOT NULL,
  refresh_token text NOT NULL,
  priority integer NOT NULL DEFAULT 1,
  folder_id text,
  last_error text,
  created_by uuid REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, email)
);
ALTER TABLE public.backup_google_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.backup_google_accounts FROM anon, authenticated;

-- One-time state values for the Google sign-in round trip (CSRF protection).
CREATE TABLE IF NOT EXISTS public.backup_oauth_states (
  state text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.backup_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.backup_oauth_states FROM anon, authenticated;

-- Linked accounts, without their tokens, in the order they are tried.
CREATE OR REPLACE FUNCTION public.list_backup_google_accounts()
RETURNS TABLE (id uuid, email text, priority integer, last_error text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Super Admin only'; END IF;
  RETURN QUERY
    SELECT a.id, a.email, a.priority, a.last_error, a.created_at
      FROM public.backup_google_accounts a
     WHERE a.company_id = public.current_company_id()
     ORDER BY a.priority, a.created_at;
END $function$;

CREATE OR REPLACE FUNCTION public.remove_backup_google_account(_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Super Admin only'; END IF;
  DELETE FROM public.backup_google_accounts
   WHERE id = _id AND company_id = public.current_company_id();
END $function$;

-- Moves an account one place up (-1) or down (+1) in the order.
CREATE OR REPLACE FUNCTION public.move_backup_google_account(_id uuid, _direction integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE _co uuid := public.current_company_id(); _ids uuid[]; _i int; _j int;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Super Admin only'; END IF;
  SELECT array_agg(a.id ORDER BY a.priority, a.created_at) INTO _ids
    FROM public.backup_google_accounts a WHERE a.company_id = _co;
  _i := array_position(_ids, _id);
  IF _i IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;
  _j := _i + sign(_direction)::int;
  IF _j < 1 OR _j > array_length(_ids, 1) THEN RETURN; END IF;
  _ids[_i] := _ids[_j]; _ids[_j] := _id;
  FOR _i IN 1 .. array_length(_ids, 1) LOOP
    UPDATE public.backup_google_accounts SET priority = _i WHERE id = _ids[_i];
  END LOOP;
END $function$;

REVOKE EXECUTE ON FUNCTION public.list_backup_google_accounts() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.remove_backup_google_account(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.move_backup_google_account(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_backup_google_accounts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_backup_google_account(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.move_backup_google_account(uuid, integer) TO authenticated;
