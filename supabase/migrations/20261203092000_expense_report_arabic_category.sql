-- The reports page listed approved expenses by the English category name, and showed
-- "—" for expenses with no category (drawer expenses from the cashier). Return the
-- Arabic name too, and label uncategorised ones. Same signature, so grants are kept.

CREATE OR REPLACE FUNCTION public.expenses_period_summary(_from date, _to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _cid uuid := public.current_company_id();
  _approved numeric := 0; _pending numeric := 0; _by_cat jsonb := '[]'::jsonb;
BEGIN
  IF NOT (public.has_permission('reports.expenses') OR public.has_permission('expenses.view') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT COALESCE(SUM(e.amount) FILTER (WHERE e.approved_at IS NOT NULL),0),
         COALESCE(SUM(e.amount) FILTER (WHERE e.approved_at IS NULL),0)
    INTO _approved, _pending
  FROM public.expenses e
  WHERE e.company_id = _cid AND e.status = 'active'
    AND e.expense_date BETWEEN _from AND _to;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('category', x.category, 'category_ar', x.category_ar, 'amount', x.amount) ORDER BY x.amount DESC), '[]'::jsonb)
    INTO _by_cat
  FROM (
    SELECT COALESCE(ec.name, 'Uncategorised') AS category,
           COALESCE(ec.name_ar, ec.name, 'بدون تصنيف') AS category_ar,
           ROUND(SUM(e.amount),2) AS amount
    FROM public.expenses e
    LEFT JOIN public.expense_categories ec ON ec.id = e.category_id
    WHERE e.company_id = _cid AND e.status = 'active' AND e.approved_at IS NOT NULL
      AND e.expense_date BETWEEN _from AND _to
    GROUP BY 1, 2
  ) x;

  RETURN jsonb_build_object(
    'approved_total', ROUND(_approved,2),
    'pending_total', ROUND(_pending,2),
    'by_category', _by_cat
  );
END
$function$;
