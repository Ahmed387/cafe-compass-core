-- "Delete a test shift" (reset_test_shift) used to delete the orders, payments and the shift
-- itself but leave behind:
--   * the treasury rows of the shift (drawer float, cash drop, card/InstaPay takings, refunds,
--     expenses), so the safe and the accounts showed money that never existed;
--   * the stock taken by the test sales (branch_stock stayed lowered);
--   * the shift's notifications and any stock bypass the cashier switched on during it.
-- This version cleans all of that up in the same transaction. The ledger and stock tables stay
-- append-only: their rows are voided (status / voided_at), never deleted. Audit rows are kept.
-- Everything else in the function is unchanged.

CREATE OR REPLACE FUNCTION public.reset_test_shift(_shift_id uuid, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s record; n_orders int; n_cash int := 0; n_stock int := 0; n_notif int := 0; n_override int := 0;
        _m record; _why text;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Super Admin only'; END IF;
  IF coalesce(length(trim(_reason)),0) < 3 THEN RAISE EXCEPTION 'Reason required'; END IF;
  SELECT * INTO s FROM shifts WHERE id = _shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift not found'; END IF;
  IF s.status <> 'closed' THEN RAISE EXCEPTION 'Close the shift first'; END IF;
  IF EXISTS (SELECT 1 FROM partner_tab_orders p JOIN orders o ON o.id=p.order_id WHERE o.shift_id=_shift_id) THEN
    RAISE EXCEPTION 'Shift has partner tab orders and cannot be reset';
  END IF;
  SELECT count(*) INTO n_orders FROM orders WHERE shift_id=_shift_id;
  _why := 'Test shift deleted: ' || trim(_reason);

  -- 1) Treasury: void every active row that belongs to this shift or to its orders,
  --    payments, refunds and expenses.
  UPDATE cash_transactions SET status = 'voided'
   WHERE status = 'active'
     AND ( (reference_type = 'shift' AND reference_id = _shift_id)
        OR (reference_type = 'order' AND reference_id IN (SELECT id FROM orders WHERE shift_id=_shift_id))
        OR (reference_type = 'order_payment' AND reference_id IN
              (SELECT p.id FROM order_payments p JOIN orders o ON o.id=p.order_id WHERE o.shift_id=_shift_id))
        OR (reference_type = 'order_refund' AND reference_id IN
              (SELECT id FROM order_refunds WHERE shift_id=_shift_id
                 OR order_id IN (SELECT id FROM orders WHERE shift_id=_shift_id)))
        OR (reference_type = 'expense' AND reference_id IN (SELECT id FROM expenses WHERE shift_id=_shift_id)) );
  GET DIAGNOSTICS n_cash = ROW_COUNT;

  -- 2) Stock: undo the sales and returns of the shift's orders (same steps as
  --    void_stock_movement: put the quantity back, fix later running balances, mark voided).
  FOR _m IN
    SELECT m.* FROM stock_movements m
     WHERE m.voided_at IS NULL
       AND ( (m.reference_type = 'order_item' AND m.reference_id IN
               (SELECT i.id FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.shift_id=_shift_id))
          OR (m.reference_type = 'order' AND m.reference_id IN (SELECT id FROM orders WHERE shift_id=_shift_id)) )
     ORDER BY m.created_at, m.id
     FOR UPDATE
  LOOP
    UPDATE branch_stock
       SET quantity = quantity - _m.quantity,
           bar_quantity = CASE WHEN _m.location = 'bar' THEN bar_quantity - _m.quantity
                               ELSE LEAST(bar_quantity, quantity - _m.quantity) END,
           updated_at = now()
     WHERE item_id = _m.item_id AND branch_id = _m.branch_id;
    UPDATE stock_movements SET balance_after = balance_after - _m.quantity
     WHERE item_id = _m.item_id AND branch_id = _m.branch_id
       AND (created_at > _m.created_at OR (created_at = _m.created_at AND id > _m.id));
    UPDATE stock_movements
       SET voided_at = now(), voided_by = public.current_profile_id(), void_reason = _why, cost_event = false
     WHERE id = _m.id;
    n_stock := n_stock + 1;
  END LOOP;

  -- 3) Notifications about this shift (opened / closed / overage alerts).
  DELETE FROM notifications WHERE data->>'shift_id' = _shift_id::text;
  GET DIAGNOSTICS n_notif = ROW_COUNT;

  -- 4) Stock bypasses switched on during the shift by its cashier: end them now.
  UPDATE stock_overrides SET expires_at = now()
   WHERE branch_id = s.branch_id
     AND profile_id = s.user_id
     AND created_at >= s.opened_at
     AND created_at <= coalesce(s.closed_at, now())
     AND expires_at > now();
  GET DIAGNOSTICS n_override = ROW_COUNT;

  PERFORM set_config('app.allow_test_reset','on',true);
  PERFORM public.log_audit('reset_test_shift','shifts','shift',_shift_id, to_jsonb(s),
    jsonb_build_object('orders_removed',n_orders,'cash_rows_voided',n_cash,'stock_moves_voided',n_stock,
                       'notifications_removed',n_notif,'stock_bypasses_ended',n_override), _reason, s.branch_id);

  DELETE FROM customer_points_transactions WHERE order_id IN (SELECT id FROM orders WHERE shift_id=_shift_id);
  UPDATE customer_vouchers SET order_id=NULL WHERE order_id IN (SELECT id FROM orders WHERE shift_id=_shift_id);
  DELETE FROM staff_penalties WHERE shift_id=_shift_id;
  DELETE FROM order_refunds WHERE shift_id=_shift_id OR order_id IN (SELECT id FROM orders WHERE shift_id=_shift_id);
  DELETE FROM order_payments WHERE order_id IN (SELECT id FROM orders WHERE shift_id=_shift_id);
  DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE shift_id=_shift_id);
  DELETE FROM orders WHERE shift_id=_shift_id;
  UPDATE customer_vouchers SET expense_id=NULL WHERE expense_id IN (SELECT id FROM expenses WHERE shift_id=_shift_id);
  DELETE FROM expenses WHERE shift_id=_shift_id;
  UPDATE purchase_payments SET shift_id=NULL WHERE shift_id=_shift_id;
  UPDATE stocktakes SET settle_shift_id=NULL WHERE settle_shift_id=_shift_id;
  DELETE FROM shifts WHERE id=_shift_id;
  PERFORM set_config('app.allow_test_reset','off',true);
  RETURN jsonb_build_object('ok',true,'orders_removed',n_orders,'cash_rows_voided',n_cash,
    'stock_moves_voided',n_stock,'notifications_removed',n_notif,'stock_bypasses_ended',n_override);
END $function$;
