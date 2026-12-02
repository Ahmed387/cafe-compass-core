-- 2026-12-02 (trial round 2): a supplier return refunded "cash from the supplier" lowered
-- the invoice's paid amount but the money never entered the treasury, so the treasury
-- showed less cash than the drawer really had. The refund now posts a treasury "in" line,
-- the mirror of record_purchase_payment's "out" line. Safe to run twice.
DO $do$
DECLARE _def text; _new text;
BEGIN
  _def := pg_get_functiondef('public.return_purchase_items(uuid, jsonb, text, text, date)'::regprocedure);
  IF position('purchase_return_refund' in _def) > 0 THEN RETURN; END IF;  -- already applied
  _new := replace(_def, '_total numeric := 0; _mode text;', '_total numeric := 0; _mode text; _acc uuid;');
  _new := replace(_new, '  PERFORM public.log_audit(''purchase.return''',
'  IF _mode = ''cash'' AND _total > 0 THEN
    _acc := public.default_cash_account(_p.company_id, ''cash'');
    IF _acc IS NOT NULL THEN
      PERFORM public.post_cash_txn(_p.company_id, _acc, ''in'', round(_total,2), ''purchase_return_refund'',
        ''cash'', COALESCE(_return_date, public.business_today()), ''purchase'', _purchase_id,
        ''استرداد كاش من المورد'', NULL, false);
    END IF;
  END IF;

  PERFORM public.log_audit(''purchase.return''');
  IF position('purchase_return_refund' in _new) = 0 OR position('_acc uuid;' in _new) = 0 THEN
    RAISE EXCEPTION 'return_purchase_items changed; patch by hand';
  END IF;
  EXECUTE _new;
END $do$;
