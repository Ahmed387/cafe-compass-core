-- Hide product and ingredient costs from staff who should not see them (cashiers).
--
-- Before this, any signed-in user could read costs straight from the API, even though no
-- cashier screen shows them:
--   * products.cost                          (every signed-in user)
--   * order_items.unit_cost / unit_waste_cost (anyone with pos.view, so cashiers)
--   * offer_advisor_data()                    (no permission check at all)
--   * purchase_cost_warnings()                (no permission check at all)
--
-- Who keeps seeing costs, unchanged from the screens they use today:
--   * products.cost            -> product_costs() (products.view_cost or Super Admin), already used by Menu Studio
--   * order item costs         -> order_item_costs() (same rule as product_demand: reports.sales,
--                                 analytics.view, products.view_cost or Super Admin); used by Reports export
--   * offer_advisor_data()     -> same rule as product_demand
--   * purchase_cost_warnings() -> purchases.view / create / update or Super Admin
-- Server functions (service role) and SECURITY DEFINER functions are not affected.
--
-- NOTE for later migrations: products and order_items now use column-level SELECT grants.
-- A new column on either table must be added to the GRANT lists at the bottom of this file,
-- or the app will get "permission denied" when it selects that column.

-- 1) Who may see costs in reports and analytics (same rule product_demand already uses).
CREATE OR REPLACE FUNCTION public.can_view_sales_costs()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  SELECT public.is_super_admin()
      OR public.has_permission('products.view_cost')
      OR public.has_permission('reports.sales')
      OR public.has_permission('analytics.view');
$$;
REVOKE EXECUTE ON FUNCTION public.can_view_sales_costs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_sales_costs() TO authenticated;

-- 2) offer_advisor_data: keep the body, add the permission check in front.
ALTER FUNCTION public.offer_advisor_data(date, date) RENAME TO _offer_advisor_data_core;
REVOKE EXECUTE ON FUNCTION public._offer_advisor_data_core(date, date) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.offer_advisor_data(_from date, _to date)
 RETURNS TABLE(product_id uuid, name text, name_ar text, category text, image_url text,
               base_price numeric, unit_cost numeric, qty numeric, revenue numeric, cost numeric,
               orders_count bigint, last_sold_at timestamp with time zone, stock_item text, stock_days numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.can_view_sales_costs() THEN
    RETURN;  -- no rows: the advisor panel shows its empty state
  END IF;
  RETURN QUERY SELECT * FROM public._offer_advisor_data_core(_from, _to);
END $$;
REVOKE EXECUTE ON FUNCTION public.offer_advisor_data(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offer_advisor_data(date, date) TO authenticated;

-- 3) purchase_cost_warnings: only for people who work on purchase invoices.
ALTER FUNCTION public.purchase_cost_warnings(jsonb) RENAME TO _purchase_cost_warnings_core;
REVOKE EXECUTE ON FUNCTION public._purchase_cost_warnings_core(jsonb) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.purchase_cost_warnings(_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
BEGIN
  IF NOT (public.is_super_admin() OR public.has_permission('purchases.view')
          OR public.has_permission('purchases.create') OR public.has_permission('purchases.update')) THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN public._purchase_cost_warnings_core(_items);
END $$;
REVOKE EXECUTE ON FUNCTION public.purchase_cost_warnings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purchase_cost_warnings(jsonb) TO authenticated;

-- 4) Sale-time cost of order lines, for the Reports export.
CREATE OR REPLACE FUNCTION public.order_item_costs(_ids uuid[])
 RETURNS TABLE(id uuid, unit_cost numeric, unit_waste_cost numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  SELECT i.id, i.unit_cost, i.unit_waste_cost
    FROM public.order_items i
    JOIN public.orders o ON o.id = i.order_id
   WHERE i.id = ANY(_ids)
     AND o.company_id = public.current_company_id()
     AND public.can_access_branch(o.branch_id)
     AND public.can_view_sales_costs();
$$;
REVOKE EXECUTE ON FUNCTION public.order_item_costs(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_item_costs(uuid[]) TO authenticated;

-- 5) Column-level SELECT: every column except the cost ones.
REVOKE SELECT ON public.products FROM anon, authenticated;
GRANT SELECT (id, company_id, category_id, name, name_ar, description, image_url, sku, base_price,
              is_taxable, is_available, is_active, display_order, created_by, created_at, updated_at,
              show_on_public_menu, track_stock)
  ON public.products TO anon, authenticated;

REVOKE SELECT ON public.order_items FROM anon, authenticated;
GRANT SELECT (id, order_id, product_id, size_id, product_name, size_name, unit_price, modifiers_total,
              quantity, line_total, status, void_reason, notes, created_at, base_price, offer_id, bundle_key)
  ON public.order_items TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
