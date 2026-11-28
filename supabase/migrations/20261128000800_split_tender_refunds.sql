-- Refunds of bills paid with more than one method go back the way they were paid (2026-11-28).
-- Before: a refund took a single method (e.g. all cash) even when the bill was paid
-- part cash / part card, so the drawer and the electronic totals went wrong.
-- Now the refund screens can pass method 'auto' ("as paid"): the refund is split over the
-- bill's tenders in proportion to what is still refundable on each, one order_refunds row per
-- tender. The first row keeps items, wallet, fault and penalties; the others point to it with
-- parent_refund_id. Customer wallet (points) and partner tab keep their existing handling.
-- Passing a specific method works exactly as before.
-- Existing functions are kept: they are renamed to *_single and wrapped. Safe to run more than once.

ALTER TABLE public.order_refunds ADD COLUMN IF NOT EXISTS parent_refund_id uuid REFERENCES public.order_refunds(id);
CREATE INDEX IF NOT EXISTS order_refunds_parent_idx ON public.order_refunds (parent_refund_id) WHERE parent_refund_id IS NOT NULL;

-- 1. Helpers -------------------------------------------------------------------------
-- What is still refundable per payment method of an order (money tenders only).
CREATE OR REPLACE FUNCTION public._refundable_by_tender(_order_id uuid, _exclude_refund uuid DEFAULT NULL)
RETURNS TABLE (method_key text, left_amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT p.method_key,
         round(SUM(p.amount) - COALESCE((SELECT SUM(r.amount) FROM public.order_refunds r
                                          WHERE r.order_id = _order_id AND r.status = 'active'
                                            AND r.method_key = p.method_key
                                            AND r.id IS DISTINCT FROM _exclude_refund), 0), 2)
    FROM public.order_payments p
   WHERE p.order_id = _order_id AND public.tender_key(p.method_key) NOT IN ('points', 'partner_tab')
   GROUP BY p.method_key
$function$;
REVOKE EXECUTE ON FUNCTION public._refundable_by_tender(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._refund_primary_tender(_order_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE((SELECT t.method_key FROM public._refundable_by_tender(_order_id) t
                    WHERE t.left_amount > 0 ORDER BY t.left_amount DESC, t.method_key LIMIT 1), 'cash')
$function$;
REVOKE EXECUTE ON FUNCTION public._refund_primary_tender(uuid) FROM PUBLIC, anon, authenticated;

-- Split one refund row over the order's tenders. The row keeps the largest part.
CREATE OR REPLACE FUNCTION public._split_refund_by_tender(_refund_id uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _r public.order_refunds; _o public.orders; _t record; _total_left numeric; _part numeric;
  _given numeric := 0; _n int := 0; _keep text; _tax numeric;
BEGIN
  SELECT * INTO _r FROM public.order_refunds WHERE id = _refund_id FOR UPDATE;
  IF _r.id IS NULL OR _r.status <> 'active' OR COALESCE(_r.amount, 0) <= 0
     OR public.tender_key(_r.method_key) IN ('points', 'partner_tab') THEN RETURN 0; END IF;
  SELECT * INTO _o FROM public.orders WHERE id = _r.order_id;
  SELECT COALESCE(SUM(left_amount), 0) INTO _total_left
    FROM public._refundable_by_tender(_r.order_id, _r.id) WHERE left_amount > 0;
  IF _total_left <= 0 THEN RETURN 0; END IF;
  SELECT t.method_key INTO _keep FROM public._refundable_by_tender(_r.order_id, _r.id) t
   WHERE t.left_amount > 0 ORDER BY t.left_amount DESC, t.method_key LIMIT 1;

  FOR _t IN SELECT t.method_key, t.left_amount FROM public._refundable_by_tender(_r.order_id, _r.id) t
             WHERE t.left_amount > 0 AND t.method_key <> _keep ORDER BY t.method_key
  LOOP
    _part := LEAST(round(_r.amount * _t.left_amount / _total_left, 2), _t.left_amount);
    CONTINUE WHEN _part <= 0;
    _tax := CASE WHEN _r.amount > 0 THEN round(COALESCE(_r.tax_amount, 0) * _part / _r.amount, 2) ELSE 0 END;
    INSERT INTO public.order_refunds (company_id, branch_id, order_id, shift_id, kind, amount, tax_amount, method_key,
      reason, status, origin, items_payload, created_by, fault, blamed_staff_id, cashback_done, parent_refund_id)
    VALUES (_r.company_id, _r.branch_id, _r.order_id, public.refund_shift_for(_o, _t.method_key), _r.kind, _part, _tax,
      _t.method_key, _r.reason, 'active', _r.origin, '[]'::jsonb, _r.created_by, _r.fault, _r.blamed_staff_id, true, _r.id);
    _given := round(_given + _part, 2);
    _n := _n + 1;
  END LOOP;

  UPDATE public.order_refunds
     SET amount = round(amount - _given, 2),
         tax_amount = round(COALESCE(tax_amount, 0) - COALESCE((SELECT SUM(tax_amount) FROM public.order_refunds
                                                              WHERE parent_refund_id = _r.id), 0), 2),
         method_key = _keep,
         shift_id = CASE WHEN method_key = _keep THEN shift_id ELSE public.refund_shift_for(_o, _keep) END
   WHERE id = _r.id;
  RETURN _n;
END $function$;
REVOKE EXECUTE ON FUNCTION public._split_refund_by_tender(uuid) FROM PUBLIC, anon, authenticated;

-- 2. Keep the existing functions under *_single names -------------------------------------
DO $$ BEGIN
  IF to_regprocedure('public.refund_order_items_attributed_single(uuid,jsonb,text,text,text,uuid)') IS NULL THEN
    ALTER FUNCTION public.refund_order_items_attributed(uuid, jsonb, text, text, text, uuid) RENAME TO refund_order_items_attributed_single;
  END IF;
  IF to_regprocedure('public.refund_order_full_single(uuid,text,text,text,uuid)') IS NULL THEN
    ALTER FUNCTION public.refund_order_full(uuid, text, text, text, uuid) RENAME TO refund_order_full_single;
  END IF;
  IF to_regprocedure('public.set_refund_bearer_single(uuid,text,uuid)') IS NULL THEN
    ALTER FUNCTION public.set_refund_bearer(uuid, text, uuid) RENAME TO set_refund_bearer_single;
  END IF;
  IF to_regprocedure('public.reassign_refund_bearer_single(uuid,text,uuid,text)') IS NULL THEN
    ALTER FUNCTION public.reassign_refund_bearer(uuid, text, uuid, text) RENAME TO reassign_refund_bearer_single;
  END IF;
  IF to_regprocedure('public.reclassify_refund_single(uuid,boolean,text)') IS NULL THEN
    ALTER FUNCTION public.reclassify_refund(uuid, boolean, text) RENAME TO reclassify_refund_single;
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.refund_order_items_attributed_single(uuid, jsonb, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refund_order_full_single(uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_refund_bearer_single(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reassign_refund_bearer_single(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reclassify_refund_single(uuid, boolean, text) FROM PUBLIC, anon, authenticated;

-- 3. Wrappers with the original names and arguments ----------------------------------------
CREATE OR REPLACE FUNCTION public.refund_order_items_attributed(_order_id uuid, _items jsonb, _method_key text,
  _reason text, _fault text, _staff_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _auto boolean := lower(COALESCE(_method_key, '')) = 'auto'; _res jsonb; _n int;
BEGIN
  IF _auto THEN _method_key := public._refund_primary_tender(_order_id); END IF;
  _res := public.refund_order_items_attributed_single(_order_id, _items, _method_key, _reason, _fault, _staff_id);
  IF _auto THEN
    _n := public._split_refund_by_tender((_res->>'refund_id')::uuid);
    _res := _res || jsonb_build_object('split_rows', _n);
  END IF;
  RETURN _res;
END $function$;

CREATE OR REPLACE FUNCTION public.refund_order_full(_order_id uuid, _reason text, _method_key text DEFAULT 'cash'::text,
  _fault text DEFAULT 'venue'::text, _staff_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _auto boolean := lower(COALESCE(_method_key, '')) = 'auto'; _res jsonb; _n int;
BEGIN
  IF _auto THEN _method_key := public._refund_primary_tender(_order_id); END IF;
  _res := public.refund_order_full_single(_order_id, _reason, _method_key, _fault, _staff_id);
  IF _auto THEN
    _n := public._split_refund_by_tender((_res->>'refund_id')::uuid);
    _res := _res || jsonb_build_object('split_rows', _n);
  END IF;
  RETURN _res;
END $function$;

-- Who bears a split refund: act on the whole family, with the family total.
CREATE OR REPLACE FUNCTION public._refund_family_prepare(INOUT _refund_id uuid, OUT _family_amount numeric, OUT _own_amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  SELECT COALESCE(parent_refund_id, id) INTO _refund_id FROM public.order_refunds WHERE id = _refund_id;
  SELECT amount INTO _own_amount FROM public.order_refunds WHERE id = _refund_id;
  SELECT round(COALESCE(SUM(amount), 0), 2) INTO _family_amount FROM public.order_refunds
   WHERE status = 'active' AND (id = _refund_id OR parent_refund_id = _refund_id);
END $function$;
REVOKE EXECUTE ON FUNCTION public._refund_family_prepare(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_refund_bearer(_refund_id uuid, _fault text, _staff_id uuid DEFAULT NULL::uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _f record; _res jsonb; _split boolean;
BEGIN
  SELECT * INTO _f FROM public._refund_family_prepare(_refund_id);
  _split := _f._family_amount <> COALESCE(_f._own_amount, 0);
  -- The charge is computed from the row's amount, so let it see the whole refund.
  IF _split THEN UPDATE public.order_refunds SET amount = _f._family_amount WHERE id = _f._refund_id; END IF;
  _res := public.set_refund_bearer_single(_f._refund_id, _fault, _staff_id);
  IF _split THEN
    UPDATE public.order_refunds SET amount = _f._own_amount WHERE id = _f._refund_id;
    UPDATE public.order_refunds c SET fault = p.fault, blamed_staff_id = p.blamed_staff_id
      FROM public.order_refunds p WHERE p.id = _f._refund_id AND c.parent_refund_id = p.id;
  END IF;
  RETURN _res;
END $function$;

CREATE OR REPLACE FUNCTION public.reassign_refund_bearer(_refund_id uuid, _fault text, _staff_id uuid DEFAULT NULL::uuid,
  _reason text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _f record; _res jsonb; _split boolean;
BEGIN
  SELECT * INTO _f FROM public._refund_family_prepare(_refund_id);
  _split := EXISTS (SELECT 1 FROM public.order_refunds WHERE parent_refund_id = _f._refund_id);
  IF _split THEN
    -- The split rows are one refund: hide them from the "other charged refunds" check.
    UPDATE public.order_refunds SET fault = NULL, blamed_staff_id = NULL WHERE parent_refund_id = _f._refund_id;
    UPDATE public.order_refunds SET amount = _f._family_amount WHERE id = _f._refund_id;
  END IF;
  _res := public.reassign_refund_bearer_single(_f._refund_id, _fault, _staff_id, _reason);
  IF _split THEN
    UPDATE public.order_refunds SET amount = _f._own_amount WHERE id = _f._refund_id;
    UPDATE public.order_refunds c SET fault = p.fault, blamed_staff_id = p.blamed_staff_id
      FROM public.order_refunds p WHERE p.id = _f._refund_id AND c.parent_refund_id = p.id;
  END IF;
  RETURN _res;
END $function$;

CREATE OR REPLACE FUNCTION public.reclassify_refund(_refund_id uuid, _as_cancellation boolean, _note text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _f record; _res jsonb;
BEGIN
  SELECT * INTO _f FROM public._refund_family_prepare(_refund_id);
  _res := public.reclassify_refund_single(_f._refund_id, _as_cancellation, _note);
  UPDATE public.order_refunds c
     SET is_cancellation = p.is_cancellation, reclassified_at = p.reclassified_at,
         reclassified_by = p.reclassified_by, reclassify_note = p.reclassify_note
    FROM public.order_refunds p WHERE p.id = _f._refund_id AND c.parent_refund_id = p.id;
  RETURN _res;
END $function$;

REVOKE EXECUTE ON FUNCTION public.refund_order_items_attributed(uuid, jsonb, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.refund_order_full(uuid, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_refund_bearer(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reassign_refund_bearer(uuid, text, uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reclassify_refund(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_order_items_attributed(uuid, jsonb, text, text, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.refund_order_full(uuid, text, text, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_refund_bearer(uuid, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reassign_refund_bearer(uuid, text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reclassify_refund(uuid, boolean, text) TO authenticated, service_role;
