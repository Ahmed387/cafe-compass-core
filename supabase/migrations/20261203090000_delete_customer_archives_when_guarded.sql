-- Deleting a customer failed with "append-only" for every customer:
-- the customers_no_delete trigger refuses any hard delete, and delete_customer
-- only fell back to archiving on a foreign-key error. Archive in both cases.
CREATE OR REPLACE FUNCTION public.delete_customer(_customer_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_c public.customers; v_history boolean;
BEGIN
  IF NOT (public.has_permission('loyalty.manage') OR public.is_super_admin()) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT * INTO v_c FROM public.customers WHERE id = _customer_id FOR UPDATE;
  IF v_c.id IS NULL OR v_c.company_id <> public.current_company_id() THEN RAISE EXCEPTION 'Customer not found'; END IF;
  IF COALESCE(v_c.wallet_balance, 0) > 0 THEN
    RAISE EXCEPTION 'العميل ليه رصيد % — صفّر الرصيد الأول قبل الحذف', v_c.wallet_balance;
  END IF;

  v_history := EXISTS (SELECT 1 FROM public.orders WHERE customer_id = _customer_id)
            OR COALESCE(v_c.points_balance, 0) <> 0 OR COALESCE(v_c.visits, 0) > 0;
  BEGIN
    IF NOT v_history THEN
      DELETE FROM public.customers WHERE id = _customer_id;
      PERFORM public.log_audit('customer.delete', 'loyalty', 'customers', _customer_id, to_jsonb(v_c), NULL, NULL, NULL);
      RETURN 'deleted';
    END IF;
  EXCEPTION WHEN foreign_key_violation OR raise_exception THEN
    -- Referenced somewhere (points/wallet ledger), or the customers_no_delete
    -- guard refuses hard deletes: archive instead, history kept.
    v_history := true;
  END;

  UPDATE public.customers SET is_active = false, updated_at = now() WHERE id = _customer_id;
  PERFORM public.log_audit('customer.archive', 'loyalty', 'customers', _customer_id, to_jsonb(v_c), NULL, NULL, NULL);
  RETURN 'archived';
END $$;
REVOKE ALL ON FUNCTION public.delete_customer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_customer(uuid) TO authenticated;
