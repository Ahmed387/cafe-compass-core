-- Two fixes found in the 2026-12-02 user trial.
--
-- 1. A profit payout may cover days up to yesterday only. A payout that included today
--    locked today, so every purchase or expense entered later that same day was refused
--    ("profit for this date was already paid out").
--
-- 2. A purchase dated today now changes the average cost from the moment it was entered,
--    not from the start of the business day. Before, the first purchase of the day re-costed
--    the morning's sales at the new price (coffee 0.60 -> 0.70 a gram in the trial).
--    A purchase entered with an earlier date (a late invoice) still counts from the start of
--    its own day, as before.

-- 1. Payout range must end before today ------------------------------------------------------
DO $patch$
DECLARE _def text; _new text;
BEGIN
  _def := pg_get_functiondef('public._payout_calc_core(uuid,date,date,numeric)'::regprocedure);
  IF position('''range_valid'', _to >= _from AND _to < _today,' IN _def) > 0 THEN
    RETURN; -- already applied
  END IF;
  _new := replace(_def, '''range_valid'', _to >= _from AND _to <= _today,',
                        '''range_valid'', _to >= _from AND _to < _today,');
  IF _new = _def THEN
    RAISE EXCEPTION 'payout range patch did not apply: _payout_calc_core changed';
  END IF;
  EXECUTE _new;
END $patch$;

-- The matching wording in the payout error (wording only, so no error if already changed).
DO $patch$
DECLARE _def text;
BEGIN
  _def := pg_get_functiondef('public.execute_payout(date,date,numeric,text)'::regprocedure);
  IF position('the range must end today or earlier' IN _def) > 0 THEN
    EXECUTE replace(_def, 'the range must end today or earlier', 'the range must end yesterday or earlier');
  END IF;
END $patch$;

-- 2. Same-day purchases count from the time they were entered ----------------------------------
CREATE OR REPLACE FUNCTION public._cost_timeline(_company uuid)
 RETURNS TABLE(item_id uuid, ts timestamp with time zone, avg_cost numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH RECURSIVE ev AS (
    SELECT m.item_id, m.id, m.quantity, COALESCE(m.unit_cost, 0) AS unit_cost,
           CASE WHEN m.reference_type = 'purchase' AND p.purchase_date IS NOT NULL
                     AND m.created_at >= public.business_day_start(p.purchase_date + 1, _company)
                -- Entered on a later day (late invoice): counts from the start of its own day.
                THEN public.business_day_start(p.purchase_date, _company)
                -- Entered on its own day (or earlier): counts from the moment it was entered.
                ELSE m.created_at END AS ts,
           m.cost_event AS costed
      FROM public.stock_movements m
      LEFT JOIN public.purchases p ON m.reference_type = 'purchase' AND p.id = m.reference_id
     WHERE m.company_id = _company AND m.movement_type NOT IN ('transfer_in', 'transfer_out') AND m.voided_at IS NULL
  ), o AS (
    SELECT ev.*, row_number() OVER (PARTITION BY ev.item_id ORDER BY ev.ts, ev.id) AS rn FROM ev
  ), walk AS (
    SELECT i.id AS item_id, 0::bigint AS rn, '-infinity'::timestamptz AS ts, 0::numeric AS onhand,
           COALESCE(NULLIF(i.opening_cost, 0), NULLIF(i.cost_per_unit, 0), 0)::numeric AS avg_cost, true AS costed
      FROM public.inventory_items i WHERE i.company_id = _company
    UNION ALL
    SELECT o.item_id, o.rn, o.ts, w.onhand + o.quantity,
           CASE WHEN NOT o.costed THEN w.avg_cost
                WHEN w.onhand <= 0 OR w.avg_cost <= 0 THEN o.unit_cost
                ELSE (w.onhand * w.avg_cost + o.quantity * o.unit_cost) / (w.onhand + o.quantity) END,
           o.costed
      FROM walk w JOIN o ON o.item_id = w.item_id AND o.rn = w.rn + 1
  )
  SELECT walk.item_id, walk.ts, round(walk.avg_cost, 6) FROM walk WHERE walk.costed
$function$;
REVOKE EXECUTE ON FUNCTION public._cost_timeline(uuid) FROM PUBLIC, anon, authenticated;
