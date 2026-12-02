-- 2026-12-02 (Ahmed): cashier floor view. A table "session" holds what a table
-- has ordered so far (sent to the kitchen, no money yet). At checkout the lines
-- go to the normal cashier flow, which creates the paid invoice, prints the bill
-- and deducts stock; the session is then closed with that invoice's id.
CREATE TABLE IF NOT EXISTS public.table_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT public.current_company_id() REFERENCES public.companies(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  table_label text NOT NULL CHECK (length(btrim(table_label)) BETWEEN 1 AND 20),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'cancelled')),
  guests int NOT NULL DEFAULT 2 CHECK (guests BETWEEN 1 AND 20),
  lines jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(lines) = 'array'),
  rounds int NOT NULL DEFAULT 0,
  opened_by uuid DEFAULT public.current_profile_id(),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- One open session per table and branch.
CREATE UNIQUE INDEX IF NOT EXISTS table_sessions_one_open
  ON public.table_sessions (branch_id, table_label) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS table_sessions_branch_recent ON public.table_sessions (branch_id, opened_at DESC);

ALTER TABLE public.table_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "table sessions read" ON public.table_sessions;
CREATE POLICY "table sessions read" ON public.table_sessions FOR SELECT TO authenticated
USING (company_id = public.current_company_id() AND public.can_access_branch(branch_id)
       AND (public.is_super_admin() OR public.has_permission('pos.view')));

DROP POLICY IF EXISTS "table sessions open" ON public.table_sessions;
CREATE POLICY "table sessions open" ON public.table_sessions FOR INSERT TO authenticated
WITH CHECK (company_id = public.current_company_id() AND public.can_access_branch(branch_id)
            AND status = 'open' AND (public.is_super_admin() OR public.has_permission('pos.create_order')));

DROP POLICY IF EXISTS "table sessions update" ON public.table_sessions;
CREATE POLICY "table sessions update" ON public.table_sessions FOR UPDATE TO authenticated
USING (company_id = public.current_company_id() AND public.can_access_branch(branch_id)
       AND (public.is_super_admin() OR public.has_permission('pos.create_order')))
WITH CHECK (company_id = public.current_company_id() AND public.can_access_branch(branch_id));

GRANT SELECT, INSERT, UPDATE ON public.table_sessions TO authenticated;

CREATE OR REPLACE FUNCTION public.touch_table_session() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $f$
BEGIN
  NEW.updated_at := now();
  IF NEW.status <> 'open' AND OLD.status = 'open' THEN NEW.closed_at := now(); END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS table_sessions_touch ON public.table_sessions;
CREATE TRIGGER table_sessions_touch BEFORE UPDATE ON public.table_sessions
FOR EACH ROW EXECUTE FUNCTION public.touch_table_session();
