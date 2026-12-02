import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Search, Trash2 } from "lucide-react";

import { useRef, useState } from "react";
import { toast } from "sonner";

import { itemMatches } from "@/lib/item-search";
import { EmptyState, NoPermission, PageHeader } from "@/components/layout/AppShell";
import { ImageThumb } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { formatMoney, friendlyError } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { isQrMenuCandidate, normalizeName, sellableAtCashier } from "@/lib/menu-names";
import { useProductImageUrls } from "@/lib/product-images";
import { ProductStudioDialog, type StudioProduct } from "@/components/menu/ProductStudioDialog";
import { fromStockUnit, unitLabel } from "@/modules/supply/units";
import {
  downloadRecipesSheet,
  planRecipeImport,
  readRecipesSheet,
  type RecipeExportRow,
  type RecipePlan,
} from "@/lib/stock-excel";

export const Route = createFileRoute("/_authenticated/menu-studio")({
  head: () => ({
    meta: [
      { title: "Menu & products — 20s Coffee" },
      {
        name: "description",
        content: "Manage categories, drinks, sizes and add-ons for the 20s Coffee menu.",
      },
      { property: "og:title", content: "Menu & products — 20s Coffee" },
      {
        property: "og:description",
        content: "Categories, products, sizes and modifiers in one place.",
      },
    ],
  }),
  component: MenuPage,
});

function MenuPage() {
  const { t, lang } = useI18n();
  const { can, me } = useAuth();
  const canViewCost = can("products.view_cost");
  const queryClient = useQueryClient();
  // Rule 5: catalog mutations belong to the owner only; managers read the menu.
  const isSuperAdmin = me?.roleNames.includes("Super Admin") ?? false;
  const canEdit = isSuperAdmin && (can("products.update") || can("products.create"));
  const canManageModifiers = canEdit;

  const [studioOpen, setStudioOpen] = useState(false);
  const [studioProduct, setStudioProduct] = useState<StudioProduct | null>(null);
  const [sizeProduct, setSizeProduct] = useState<{ id: string; name: string } | null>(null);
  const [sizeForm, setSizeForm] = useState({ name: "", name_ar: "", price_delta: "" });
  const [productToDelete, setProductToDelete] = useState<{ id: string; name: string } | null>(null);
  const [productQuery, setProductQuery] = useState("");
  // Clicking a count card shows only the products it counts, so gaps are fixed from one list.
  const [gapFilter, setGapFilter] = useState<"all" | "noRecipe" | "noPrice" | "qr">("all");
  const [zeroCostOpen, setZeroCostOpen] = useState(false);

  const products = useQuery({
    queryKey: ["products"],
    enabled: can("products.view"),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select(
          "id, name, name_ar, base_price, image_url, is_available, is_active, track_stock, show_on_public_menu, category_id, categories(name, name_ar), product_sizes(id, name, name_ar, price_delta)",
        )
        .eq("is_active", true)
        .order("display_order");

      if (error) throw error;
      return data ?? [];
    },
  });

  const label = (row: { name: string; name_ar: string | null }) =>
    lang === "ar" ? row.name_ar || row.name : row.name;
  const tr = (arText: string, enText: string) => (lang === "ar" ? arText : enText);

  // Which products already have a stock recipe — drives the status badge and the visibility toggle.
  const recipeLinks = useQuery({
    queryKey: ["product-recipe-links"],
    enabled: can("products.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("product_recipes").select("product_id");
      if (error) throw error;
      return new Set((data ?? []).map((row) => row.product_id));
    },
  });
  const hasRecipe = (id: string) => recipeLinks.data?.has(id) ?? false;

  // Every active cashier product is on the QR menu: under its own entry when the QR list has the name
  // (it then takes this price), otherwise added automatically under its section.
  const qrNames = useQuery({
    queryKey: ["qr-menu-names"],
    queryFn: async () => {
      const { data, error } = await supabase.from("soft_opening_items").select("name_ar").eq("is_active", true);
      if (error) throw error;
      return new Set((data ?? []).map((row) => normalizeName(String(row.name_ar))));
    },
  });
  const sellable = (p: { id: string; track_stock?: boolean | null }) => sellableAtCashier(p, hasRecipe(p.id));
  const onQrMenu = (p: {
    id: string;
    name_ar: string | null;
    name: string;
    base_price: number | string;
    track_stock?: boolean | null;
  }) =>
    (qrNames.data?.has(normalizeName(p.name_ar || p.name)) ?? false) || (isQrMenuCandidate(p) && sellable(p));


  const imageUrls = useProductImageUrls((products.data ?? []).map((p) => p.image_url));
  const imageOf = (path: string | null) => (path ? (imageUrls.data?.get(path) ?? null) : null);

  // Cost is protected at the database level; only permitted roles can read it.
  const productCosts = useQuery({
    queryKey: ["product-costs"],
    enabled: canViewCost,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("product_costs");
      if (error) throw error;
      const map = new Map<string, number>();
      for (const row of data ?? []) map.set(row.product_id, Number(row.cost));
      return map;
    },
  });
  const costOf = (id: string) => productCosts.data?.get(id) ?? 0;

  const archiveProduct = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.rpc("delete_product_hard", { _product_id: id });
      if (error) throw error;
      return data as unknown as { mode: string };
    },
    onSuccess: (result) => {
      setProductToDelete(null);
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      toast.success(
        result?.mode === "deactivated"
          ? tr(
              "المنتج مستخدم في فواتير سابقة، فتم تعطيله بدل حذفه للحفاظ على الفواتير.",
              "This product is used on past invoices, so it was disabled instead of deleted.",
            )
          : tr("تم حذف المنتج نهائياً.", "Product permanently deleted."),
      );
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  // Owner edits a sale price straight from the table; the QR menu and the cashier read the same row.
  const updatePrice = useMutation({
    mutationFn: async (input: { id: string; price: number }) => {
      const { error } = await supabase.from("products").update({ base_price: input.price }).eq("id", input.id);
      if (error) throw error;
      await supabase.rpc("log_audit", {
        _action: "product.price_change",
        _module: "products",
        _entity_type: "products",
        _entity_id: input.id,
        _new_values: { base_price: input.price },
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      toast.success(tr("تم حفظ السعر. هيظهر في الكاشير والـ QR فوراً.", "Price saved. The cashier and QR menu show it now."));
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  const toggleProduct = useMutation({
    mutationFn: async (product: { id: string; is_available: boolean }) => {
      const { error } = await supabase
        .from("products")
        .update({ is_available: !product.is_available })
        .eq("id", product.id);
      if (error) throw error;
      await supabase.rpc("log_audit", {
        _action: product.is_available ? "product.mark_unavailable" : "product.mark_available",
        _module: "products",
        _entity_type: "products",
        _entity_id: product.id,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["pos-products"] });
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  const addSize = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("product_sizes").insert({
        product_id: sizeProduct!.id,
        name: sizeForm.name,
        name_ar: sizeForm.name_ar || null,
        price_delta: Number(sizeForm.price_delta || 0),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setSizeForm({ name: "", name_ar: "", price_delta: "" });
      setSizeProduct(null);
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      toast.success(lang === "ar" ? "تم إضافة الحجم." : "Size added.");
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });

  // Raw materials still priced at zero make recipe costs and margins look better than they are.
  const zeroCostItems = useQuery({
    queryKey: ["inventory-items", "zero-cost"],
    enabled: canEdit,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_items")
        .select("id, name, name_ar, unit, cost_per_unit")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []).filter((row) => Number(row.cost_per_unit ?? 0) <= 0);
    },
  });

  const matchesGap = (p: { id: string; base_price: number | string; name: string; name_ar: string | null; track_stock?: boolean | null }) =>
    gapFilter === "noRecipe"
      ? !hasRecipe(p.id)
      : gapFilter === "noPrice"
        ? Number(p.base_price) <= 0
        : gapFilter === "qr"
          ? onQrMenu(p)
          : true;

  const [exporting, setExporting] = useState(false);
  const recipeFileRef = useRef<HTMLInputElement>(null);
  const [recipeImport, setRecipeImport] = useState<ReturnType<typeof planRecipeImport> | null>(null);

  /** Reads a filled recipe sheet and shows what will change before anything is saved. */
  const readRecipeFile = async (file: File) => {
    try {
      const [rows, inv, current] = await Promise.all([
        readRecipesSheet(file),
        supabase.from("inventory_items").select("id, name, name_ar, unit").eq("is_active", true),
        supabase.from("product_recipes").select("product_id, item_id, quantity, unit, size_id"),
      ]);
      if (inv.error) throw inv.error;
      if (current.error) throw current.error;
      const plan = planRecipeImport(rows, products.data ?? [], inv.data ?? []);
      // A recipe that comes back exactly as it is now is not listed or saved again.
      const sig = (lines: Array<{ item_id: string; quantity: number | string; unit: string | null }>) =>
        lines
          .map((l) => `${l.item_id}:${Number(l.quantity)}:${l.unit ?? ""}`)
          .sort()
          .join("|");
      const stockUnit = new Map((inv.data ?? []).map((i) => [i.id, i.unit]));
      const now = new Map<string, string>();
      for (const id of new Set((current.data ?? []).map((r) => r.product_id)))
        now.set(
          id,
          sig(
            (current.data ?? [])
              .filter((r) => r.product_id === id && !r.size_id)
              // Older lines have no unit: they are in the material's own unit.
              .map((r) => ({ ...r, unit: r.unit || stockUnit.get(r.item_id) || "" })),
          ),
        );
      setRecipeImport({
        ...plan,
        plans: plan.plans.filter(
          (p) => p.price !== null || (p.lines.length > 0 && sig(p.lines) !== now.get(p.product_id)),
        ),
      });
    } catch (error) {
      toast.error(friendlyError(error, lang));
    }
  };

  const saveRecipeImport = useMutation({
    mutationFn: async (plans: RecipePlan[]) => {
      // Size-specific lines (from the recipe matrix) are kept as they are.
      const { data: sized, error: sizedError } = await supabase
        .from("product_recipes")
        .select("product_id, item_id, quantity, unit, size_id")
        .in("product_id", plans.map((p) => p.product_id))
        .not("size_id", "is", null);
      if (sizedError) throw sizedError;
      for (const plan of plans) {
        if (plan.lines.length > 0) {
          const { error } = await supabase.rpc("save_recipe_matrix", {
            _product_id: plan.product_id,
            _lines: [
              ...plan.lines.map((l) => ({ item_id: l.item_id, quantity: l.quantity, unit: l.unit, size_id: null })),
              ...(sized ?? [])
                .filter((row) => row.product_id === plan.product_id)
                .map((row) => ({ item_id: row.item_id, quantity: Number(row.quantity), unit: row.unit, size_id: row.size_id })),
            ],
          });
          if (error) throw new Error(`${plan.product}: ${friendlyError(error, lang)}`);
        }
        if (plan.price !== null) await updatePrice.mutateAsync({ id: plan.product_id, price: plan.price });
      }
      return plans.length;
    },
    onSuccess: (count) => {
      toast.success(tr(`اتحفظت وصفات ${count} صنف.`, `Saved ${count} recipes.`));
      setRecipeImport(null);
      for (const key of ["products", "product-costs", "product-recipe-links", "pos-products", "recipe-matrix", "recipe-matrix-base", "recipe-costs", "studio-recipe"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (error) => toast.error(friendlyError(error, lang)),
  });
  /** Every recipe in one Excel sheet: product, category, price, material, quantity, unit (and cost when allowed). */
  const exportRecipes = async () => {
    setExporting(true);
    try {
      const [r, inv] = await Promise.all([
        supabase.from("product_recipes").select("product_id, item_id, quantity, unit, size_id"),
        supabase.from("inventory_items").select("id, name, name_ar, unit, cost_per_unit"),
      ]);
      if (r.error) throw r.error;
      if (inv.error) throw inv.error;
      const items = new Map((inv.data ?? []).map((i) => [i.id, i]));
      const rows: RecipeExportRow[] = [];
      for (const product of products.data ?? []) {
        const lines = (r.data ?? []).filter((x) => x.product_id === product.id && !x.size_id);
        // A product with no recipe still gets a row, so the sheet doubles as a fill-in template.
        if (lines.length === 0)
          rows.push({
            product: product.name_ar || product.name,
            category: product.categories ? product.categories.name_ar || product.categories.name : "",
            price: Number(product.base_price),
            material: "",
            qty: "",
            unit: "",
            cost: "",
          });
        for (const line of lines) {
          const item = items.get(line.item_id);
          const stockUnit = item?.unit ?? "";
          const unit = line.unit || stockUnit;
          rows.push({
            product: product.name_ar || product.name,
            category: product.categories ? product.categories.name_ar || product.categories.name : "",
            price: Number(product.base_price),
            material: item ? item.name_ar || item.name : "—",
            qty: Math.round(fromStockUnit(Number(line.quantity), unit, stockUnit) * 1000) / 1000,
            unit: unitLabel(unit),
            cost: canViewCost ? Math.round(Number(line.quantity) * Number(item?.cost_per_unit ?? 0) * 100) / 100 : 0,
          });
        }
      }
      await downloadRecipesSheet(rows, canViewCost);
    } catch (error) {
      toast.error(friendlyError(error, lang));
    } finally {
      setExporting(false);
    }
  };

  if (!can("products.view")) return <NoPermission message={t("common.noAccess")} />;

  return (
    <div>
      <PageHeader
        title={t("menu.title")}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={exporting} onClick={() => void exportRecipes()}>
              {tr("تصدير الوصفات Excel", "Export recipes (Excel)")}
            </Button>
            {canEdit && (
              <Button variant="outline" onClick={() => recipeFileRef.current?.click()}>
                {tr("استيراد وصفات من Excel", "Import recipes (Excel)")}
              </Button>
            )}
            <input
              ref={recipeFileRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              aria-label={tr("ملف الوصفات", "Recipes file")}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void readRecipeFile(f);
                e.target.value = "";
              }}
            />
            {canEdit && (
              <Button
                onClick={() => {
                  setStudioProduct(null);
                  setStudioOpen(true);
                }}
              >
                + {t("menu.newProduct")}
              </Button>
            )}
          </div>
        }
      />

      <div className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              filter: "all" as const,
              icon: "📦",
              label: tr("إجمالي الأصناف النشطة", "Active products"),
              value: (products.data ?? []).length,
              tone: "text-foreground",
            },
            {
              filter: "noRecipe" as const,
              icon: "⚠️",
              label: tr("أصناف بحاجة لوصفة", "Products needing a recipe"),
              value: (products.data ?? []).filter((p) => !hasRecipe(p.id)).length,
              tone: "text-rose-600 dark:text-rose-400",
            },
            {
              filter: "noPrice" as const,
              icon: "💲",
              label: tr("أصناف ناقصة سعر", "Products without a price"),
              value: (products.data ?? []).filter((p) => Number(p.base_price) <= 0).length,
              tone: "text-amber-600 dark:text-amber-400",
            },
            {
              filter: "qr" as const,
              icon: "🌐",
              label: tr("المعروض في منيو الـ QR", "Visible on QR menu"),
              value: (products.data ?? []).filter(onQrMenu).length,
              tone: "text-emerald-600 dark:text-emerald-400",
            },
          ].map((metric) => (
            <button
              type="button"
              key={metric.label}
              aria-pressed={gapFilter === metric.filter}
              onClick={() => setGapFilter((cur) => (cur === metric.filter ? "all" : metric.filter))}
              className={`card-surface rounded-xl border bg-card p-4 text-start transition-colors hover:border-primary/60 ${
                gapFilter === metric.filter && metric.filter !== "all" ? "border-primary ring-2 ring-primary/30" : "border-border"
              }`}
            >
              <p className="text-sm text-muted-foreground">
                {metric.icon} {metric.label}
              </p>
              <p className={`mt-1 text-2xl font-bold tabular-nums ${metric.tone}`}>
                {metric.value}
              </p>
              {metric.filter !== "all" && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {gapFilter === metric.filter ? tr("اضغط لعرض الكل", "Tap to show all") : tr("اضغط لعرضهم بس", "Tap to list them")}
                </p>
              )}
            </button>
          ))}
          {canEdit && (
            <button
              type="button"
              onClick={() => setZeroCostOpen(true)}
              className="card-surface rounded-xl border border-border bg-card p-4 text-start transition-colors hover:border-primary/60"
            >
              <p className="text-sm text-muted-foreground">🧪 {tr("خامات تكلفتها صفر", "Materials costing 0")}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {zeroCostItems.data?.length ?? "…"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">{tr("اضغط واكتب أسعارها", "Tap to price them")}</p>
            </button>
          )}
        </div>
        {gapFilter !== "all" && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
            <span>
              {gapFilter === "noRecipe"
                ? tr("بتشوف الأصناف اللي من غير وصفة بس. اضغط \"بلا وصفة ❌\" جنب أي صنف وضيف خاماته.", "Showing products without a recipe. Tap \"No recipe\" to add one.")
                : gapFilter === "noPrice"
                  ? tr("بتشوف الأصناف اللي من غير سعر بس. اكتب السعر في الخانة واضغط Enter.", "Showing products without a price. Type the price and press Enter.")
                  : tr("بتشوف الأصناف اللي ظاهرة في منيو الـ QR بس.", "Showing products on the QR menu.")}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setGapFilter("all")}>
              {tr("عرض الكل", "Show all")}
            </Button>
          </div>
        )}

        {(products.data ?? []).length > 0 && (
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              className="ps-9"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder={tr("ابحث عن صنف بالاسم أو القسم…", "Search by name or category…")}
              aria-label={tr("بحث الأصناف", "Search products")}
            />
          </div>
        )}

        {!products.data || products.data.length === 0 ? (
          <EmptyState message={t("menu.emptyProducts")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-14"></TableHead>
                  <TableHead>{t("common.name")}</TableHead>
                  <TableHead>{t("menu.category")}</TableHead>
                  <TableHead>{t("menu.price")}</TableHead>
                  {canViewCost && <TableHead>{t("menu.cost")}</TableHead>}
                  <TableHead>{t("menu.sizes")}</TableHead>
                  <TableHead>{tr("حالة الوصفة", "Recipe status")}</TableHead>
                  <TableHead>{tr("منيو الـ QR", "QR menu")}</TableHead>
                  <TableHead>{t("common.status")}</TableHead>
                  {canEdit && <TableHead>{t("common.actions")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.data.filter((product) => productMatches(product, productQuery) && matchesGap(product)).map((product) => (
                  <TableRow key={product.id}>
                    <TableCell>
                      <ImageThumb src={imageOf(product.image_url)} alt={label(product)} />
                    </TableCell>
                    <TableCell className="font-medium">{label(product)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {product.categories ? label(product.categories) : "—"}
                    </TableCell>
                    <TableCell>
                      {canEdit ? (
                        <InlinePrice
                          price={Number(product.base_price)}
                          label={label(product)}
                          ar={lang === "ar"}
                          onSave={(price) => updatePrice.mutateAsync({ id: product.id, price })}
                        />
                      ) : (
                        formatMoney(Number(product.base_price), "EGP", lang)
                      )}
                      {Number(product.base_price) <= 0 && (
                        <Badge variant="destructive" className="ms-2">{tr("ناقص سعر", "No price")}</Badge>
                      )}
                    </TableCell>
                    {canViewCost && (
                      <TableCell className="text-muted-foreground">
                        {formatMoney(costOf(product.id), "EGP", lang)}
                        {Number(product.base_price) > 0 && costOf(product.id) > 0 && (
                          <span className="block text-[11px]">
                            {tr("ربح", "Margin")} {formatMoney(Number(product.base_price) - costOf(product.id), "EGP", lang)} ·{" "}
                            {Math.round(((Number(product.base_price) - costOf(product.id)) / Number(product.base_price)) * 100)}%
                          </span>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="text-muted-foreground">
                      {product.product_sizes.length
                        ? product.product_sizes
                            .map((size) => `${label(size)} (+${Number(size.price_delta)})`)
                            .join(", ")
                        : "—"}
                    </TableCell>
                    <TableCell>
                      {hasRecipe(product.id) ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          {tr("له وصفة ✅", "Has recipe ✅")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          title={tr(
                            "اضغط لإضافة وصفة مخزنية لهذا المنتج",
                            "Click to add a stock recipe for this product",
                          )}
                          onClick={() => {
                            setStudioProduct({
                              id: product.id,
                              name: product.name,
                              name_ar: product.name_ar,
                              base_price: product.base_price,
                              category_id: product.category_id,
                              image_url: product.image_url,
                              track_stock: product.track_stock,
                            });
                            setStudioOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/12 px-2.5 py-0.5 text-xs font-semibold text-rose-700 transition-all duration-200 hover:bg-rose-500/20 dark:text-rose-300"
                        >
                          {tr("بلا وصفة ❌", "No recipe ❌")}
                        </button>
                      )}
                      {!sellable(product) && (
                        <div className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                          {tr("مش هيتباع في الكاشير", "Can't be sold at the cashier")}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      {onQrMenu(product) ? (
                        <Badge variant="secondary">{tr("في منيو الـ QR", "On QR menu")}</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">{tr("مش في المنيو", "Not listed")}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={product.is_available ? "secondary" : "outline"}>
                        {product.is_available ? t("menu.available") : t("menu.unavailable")}
                      </Badge>
                    </TableCell>
                    {canEdit && (
                      <TableCell className="space-x-2 whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setStudioProduct({
                              id: product.id,
                              name: product.name,
                              name_ar: product.name_ar,
                              base_price: product.base_price,
                              category_id: product.category_id,
                              image_url: product.image_url,
                              track_stock: product.track_stock,
                            });
                            setStudioOpen(true);
                          }}
                        >
                          {t("common.edit")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSizeProduct({ id: product.id, name: label(product) })}
                        >
                          {t("menu.addSize")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            toggleProduct.mutate({
                              id: product.id,
                              is_available: product.is_available,
                            })
                          }
                        >
                          {product.is_available ? t("common.disable") : t("common.enable")}
                        </Button>
                        {isSuperAdmin && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            aria-label={t("common.delete")}
                            onClick={() =>
                              setProductToDelete({ id: product.id, name: label(product) })
                            }
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <ProductStudioDialog
        open={studioOpen}
        onOpenChange={setStudioOpen}
        product={studioProduct}
        companyId={me!.profile.company_id}
        currency={me?.company?.currency ?? "EGP"}
      />

      <Dialog open={recipeImport !== null} onOpenChange={(open) => !open && setRecipeImport(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("مراجعة الوصفات قبل الحفظ", "Review recipes before saving")}</DialogTitle>
          </DialogHeader>
          {recipeImport && (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                {tr(
                  "الأصناف دي وصفتها هتتبدّل باللي في الشيت. الأصناف اللي مش في الشيت أو من غير خامات مش هتتلمس.",
                  "These products get the recipe from the sheet. Products not in the sheet are untouched.",
                )}
              </p>
              {recipeImport.plans.length === 0 ? (
                <EmptyState message={tr("مفيش تغيير في الشيت. اكتب الخامات تحت كل صنف أو عدّل الكميات.", "Nothing changed in the sheet.")} />
              ) : (
                <ul className="space-y-2">
                  {recipeImport.plans.map((plan) => (
                    <li key={plan.product_id} className="rounded-md border border-border p-2">
                      <span className="font-semibold">{plan.product}</span>
                      {plan.price !== null && (
                        <Badge variant="secondary" className="ms-2">
                          {tr("سعر جديد", "New price")} {plan.price}
                        </Badge>
                      )}
                      {plan.lines.length > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          {plan.lines.map((l) => `${l.material} ${l.unit === "kg" || l.unit === "l" ? l.quantity / 1000 : l.quantity} ${unitLabel(l.unit)}`).join("، ")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {(recipeImport.unknownProducts.length > 0 ||
                recipeImport.unknownMaterials.length > 0 ||
                recipeImport.badLines.length > 0) && (
                <div className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">
                  {recipeImport.unknownProducts.length > 0 && (
                    <p>{tr("أصناف مش موجودة في المنيو (اتسابت): ", "Unknown products (skipped): ")}{recipeImport.unknownProducts.join("، ")}</p>
                  )}
                  {recipeImport.unknownMaterials.length > 0 && (
                    <p>{tr("خامات مش موجودة في المخزن (اتسابت): ", "Unknown materials (skipped): ")}{recipeImport.unknownMaterials.join("، ")}</p>
                  )}
                  {recipeImport.badLines.length > 0 && (
                    <p>{tr("سطور الكمية أو الوحدة فيها غلط (اتسابت): ", "Bad quantity/unit (skipped): ")}{recipeImport.badLines.join("، ")}</p>
                  )}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecipeImport(null)}>
              {tr("إلغاء", "Cancel")}
            </Button>
            <Button
              disabled={!recipeImport || recipeImport.plans.length === 0 || saveRecipeImport.isPending}
              onClick={() => recipeImport && saveRecipeImport.mutate(recipeImport.plans)}
            >
              {tr(`حفظ ${recipeImport?.plans.length ?? 0} صنف`, `Save ${recipeImport?.plans.length ?? 0}`)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ZeroCostMaterialsDialog
        open={zeroCostOpen}
        onOpenChange={setZeroCostOpen}
        items={zeroCostItems.data ?? []}
        ar={lang === "ar"}
      />

      <Dialog open={sizeProduct !== null} onOpenChange={(open) => !open && setSizeProduct(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("menu.addSize")} — {sizeProduct?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>{t("menu.nameEn")}</Label>
              <Input
                value={sizeForm.name}
                onChange={(event) => setSizeForm({ ...sizeForm, name: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>{t("menu.nameAr")}</Label>
              <Input
                value={sizeForm.name_ar}
                onChange={(event) => setSizeForm({ ...sizeForm, name_ar: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>{t("menu.priceDelta")}</Label>
              <Input
                type="number"
                step="0.01"
                value={sizeForm.price_delta}
                onChange={(event) => setSizeForm({ ...sizeForm, price_delta: event.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => addSize.mutate()} disabled={!sizeForm.name || addSize.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={productToDelete !== null}
        onOpenChange={(open) => !open && setProductToDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {tr(
                `هل أنت متأكد من حذف المنتج ${productToDelete?.name ?? ""}؟`,
                `Delete the product ${productToDelete?.name ?? ""}?`,
              )}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {tr(
              "سيتم إخفاء المنتج من المنيو ونقاط البيع ومنيو الـQR، ويبقى محفوظًا في الفواتير والتقارير السابقة.",
              "The product is hidden from the menu, POS and QR menu, and stays intact on past invoices and reports.",
            )}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProductToDelete(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={archiveProduct.isPending}
              onClick={() => productToDelete && archiveProduct.mutate(productToDelete.id)}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Matches the product name or its category, in Arabic or English. */
function productMatches(
  product: { id: string; name: string; name_ar?: string | null; categories?: { name: string; name_ar?: string | null } | null },
  query: string,
) {
  return itemMatches(
    {
      id: product.id,
      name: `${product.name} ${product.categories?.name ?? ""}`,
      name_ar: `${product.name_ar ?? ""} ${product.categories?.name_ar ?? ""}`,
    },
    query,
  );
}

/** A sale price the owner can type over; saves on Enter or when the field loses focus. */
function InlinePrice({
  price,
  label,
  ar,
  onSave,
}: {
  price: number;
  label: string;
  ar: boolean;
  onSave: (price: number) => Promise<unknown>;
}) {
  const [value, setValue] = useState(String(price));
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(price);
  if (shown !== price) {
    setShown(price);
    setValue(String(price));
  }
  const commit = async () => {
    const next = Number(value);
    if (!Number.isFinite(next) || next < 0 || next === price) {
      setValue(String(price));
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
    } catch {
      setValue(String(price));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Input
      type="number"
      inputMode="decimal"
      min={0}
      step="0.5"
      value={value}
      disabled={saving}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setValue(String(price));
      }}
      aria-label={ar ? `سعر ${label}` : `Price of ${label}`}
      className="h-8 w-24 tabular-nums"
    />
  );
}

/**
 * Raw materials still at cost 0, priced inline. The owner types the price of a kilo / litre / piece
 * (how materials are bought) and it is stored per gram / ml / piece: 350 per kg → 0.35 per g.
 */
function ZeroCostMaterialsDialog({
  open,
  onOpenChange,
  items,
  ar,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Array<{ id: string; name: string; name_ar: string | null; unit: string }>;
  ar: boolean;
}) {
  const queryClient = useQueryClient();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [term, setTerm] = useState("");
  const tr = (a: string, e: string) => (ar ? a : e);
  const shownItems = items.filter((i) => itemMatches(i, term));
  const bulkUnit = (unit: string) => (unit === "g" ? "kg" : unit === "ml" ? "l" : unit);
  const factor = (unit: string) => (unit === "g" || unit === "ml" ? 1000 : 1);
  const filled = items.filter((i) => Number(prices[i.id]) > 0);
  const save = useMutation({
    mutationFn: async () => {
      for (const item of filled) {
        const cost = Math.round((Number(prices[item.id]) / factor(item.unit)) * 1_000_000) / 1_000_000;
        const { error } = await supabase.from("inventory_items").update({ cost_per_unit: cost }).eq("id", item.id);
        if (error) throw error;
      }
      return filled.length;
    },
    onSuccess: (count) => {
      toast.success(tr(`اتحفظت أسعار ${count} خامة. تكلفة الأصناف اتحدثت.`, `Saved ${count} material costs.`));
      setPrices({});
      for (const key of ["inventory-items", "product-costs", "studio-inventory", "recipe-matrix-base", "recipe-costs"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      onOpenChange(false);
    },
    onError: (error) => toast.error(friendlyError(error, ar ? "ar" : "en")),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tr("خامات تكلفتها صفر", "Materials costing 0")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {tr(
            "اكتب سعر الكيلو أو اللتر أو القطعة زي ما بتشتريه. مثال: بن 1 كجم بـ 900 ج، اكتب 900.",
            "Type the price per kilo, litre or piece as you buy it. Example: coffee 900 per kg.",
          )}
        </p>
        {items.length === 0 ? (
          <EmptyState message={tr("مفيش خامات تكلفتها صفر 👌", "No materials at zero cost 👌")} />
        ) : (
          <div className="space-y-2">
            <Input
              type="search"
              placeholder={tr("دوّر على خامة…", "Search…")}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
            {shownItems.map((item) => (
              <div key={item.id} className="flex items-center gap-2 rounded-md border border-border p-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.name_ar || item.name}</span>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  className="h-8 w-28 tabular-nums"
                  value={prices[item.id] ?? ""}
                  onChange={(e) => setPrices((s) => ({ ...s, [item.id]: e.target.value }))}
                  aria-label={tr(`سعر ${item.name_ar || item.name}`, `Price of ${item.name}`)}
                />
                <span className="w-20 shrink-0 text-xs text-muted-foreground">
                  {tr("ج لكل", "per")} {unitLabel(bulkUnit(item.unit))}
                </span>
              </div>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tr("إغلاق", "Close")}
          </Button>
          <Button disabled={filled.length === 0 || save.isPending} onClick={() => save.mutate()}>
            {tr(`حفظ ${filled.length} سعر`, `Save ${filled.length}`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
