import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";

import { isQrMenuCandidate, normalizeName, sellableAtCashier } from "./menu-names";
import { buildProductMenu, type MenuArt, type MenuCategory, type MenuProduct } from "./qr-menu";

import type {
  ServeType,
  SoftOpeningAddon,
  SoftOpeningCategory,
  SoftOpeningItem,
  SoftOpeningVariant,
} from "./soft-opening-catalog";
import { ITEM_IMAGE_KEYS } from "./soft-opening-catalog";

type CategoryRow = Omit<SoftOpeningCategory, "items">;
type ItemRow = Omit<SoftOpeningItem, "variants" | "addons">;

export const getSoftOpeningCatalog = createServerFn({ method: "GET" }).handler(
  async (): Promise<SoftOpeningCategory[]> => buildCatalog(false),
);

/**
 * The public QR menu: the soft-opening catalog plus every active cashier product it does not list
 * yet, so a product added at the cashier shows up for customers without a second entry.
 */
export const getQrMenuCatalog = createServerFn({ method: "GET" }).handler(
  async (): Promise<SoftOpeningCategory[]> => {
    const [legacy, live] = await Promise.all([buildCatalog(false).catch(() => []), liveMenuRows()]);
    // No server key or the read failed: keep the old QR list (with cashier prices) rather than an empty menu.
    if (!live || live.products.length === 0) return buildCatalog(true);
    const art = new Map<string, MenuArt>();
    for (const item of legacy.flatMap((c) => c.items)) {
      const value = { image_key: item.image_key, serve_type: item.serve_type, addons: item.addons };
      art.set(normalizeName(item.name_ar), value);
      if (item.name_en) art.set(normalizeName(item.name_en), value);
    }
    const photos = await signProductPhotos(live.products.map((p) => p.image_url).filter((u): u is string => Boolean(u)));
    return buildProductMenu(live.products, live.categories, art, photos, ITEM_IMAGE_KEYS);
  },
);

/** Active cashier products and categories, read on the server (products are not public). Null on failure. */
async function liveMenuRows(): Promise<{ products: MenuProduct[]; categories: MenuCategory[] } | null> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [products, categories] = await Promise.all([
      supabaseAdmin
        .from("products")
        .select(
          "id, name, name_ar, base_price, is_available, image_url, display_order, category_id, sizes:product_sizes(id, name, name_ar, price_delta, is_active, display_order)",
        )
        .eq("is_active", true),
      supabaseAdmin.from("categories").select("id, name, name_ar, display_order").eq("is_active", true),
    ]);
    if (products.error) throw products.error;
    if (categories.error) throw categories.error;
    return {
      products: (products.data ?? []) as unknown as MenuProduct[],
      categories: (categories.data ?? []) as MenuCategory[],
    };
  } catch (e) {
    console.error("[menu] cashier products unavailable, using the old QR list", e);
    return null;
  }
}

async function buildCatalog(includeCashierOnly: boolean): Promise<SoftOpeningCategory[]> {
    const client = createClient(
      process.env["SUPABASE_URL"]!,
      process.env["SUPABASE_PUBLISHABLE_KEY"]!,
      { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
    );
    const [categoriesResult, itemsResult, variantsResult, addonsResult] = await Promise.all([
      client
        .from("soft_opening_categories")
        .select("id,slug,name_ar,name_en,display_order")
        .eq("is_active", true)
        .order("display_order"),
      client
        .from("soft_opening_items")
        .select("id,category_id,slug,name_ar,name_en,price,image_key,display_order,serve_type,is_available")
        .eq("is_active", true)
        .order("display_order"),
      client
        .from("soft_opening_item_variants")
        .select("id,item_id,key,name_ar,name_en,price,display_order")
        .eq("is_active", true)
        .order("display_order"),
      client
        .from("soft_opening_item_addons")
        .select("id,item_id,key,name_ar,name_en,price,display_order")
        .eq("is_active", true)
        .order("display_order"),
    ]);
    if (addonsResult.error) throw addonsResult.error;
    const addonsByItem = new Map<string, SoftOpeningAddon[]>();
    for (const row of addonsResult.data ?? []) {
      const addon: SoftOpeningAddon = { id: String(row.id), key: String(row.key), name_ar: String(row.name_ar), name_en: String(row.name_en), price: Number(row.price) };
      addonsByItem.set(String(row.item_id), [...(addonsByItem.get(String(row.item_id)) ?? []), addon]);
    }
    if (categoriesResult.error) throw categoriesResult.error;
    if (itemsResult.error) throw itemsResult.error;
    if (variantsResult.error) throw variantsResult.error;

    const variantsByItem = new Map<string, SoftOpeningVariant[]>();
    for (const row of variantsResult.data ?? []) {
      const variant: SoftOpeningVariant = {
        id: String(row.id),
        key: String(row.key),
        name_ar: String(row.name_ar),
        name_en: String(row.name_en),
        price: Number(row.price),
        display_order: Number(row.display_order),
      };
      const itemId = String(row.item_id);
      variantsByItem.set(itemId, [...(variantsByItem.get(itemId) ?? []), variant]);
    }

    const cashierRows = await activeCashierProducts();
    const cashier = cashierPricesByName(cashierRows);

    const itemsByCategory = new Map<string, SoftOpeningItem[]>();
    for (const row of (itemsResult.data ?? []) as ItemRow[]) {
      const live = cashier.get(normalizeName(row.name_ar));
      const item: SoftOpeningItem = {
        ...row,
        // One catalog: when the cashier has the same product, its price and availability win.
        price: live ? live.price : Number(row.price),
        display_order: Number(row.display_order),
        serve_type: (row.serve_type as ServeType) ?? "none",
        is_available: row.is_available !== false && live?.available !== false,
        variants: variantsByItem.get(row.id) ?? [],
        addons: addonsByItem.get(row.id) ?? [],
      };
      itemsByCategory.set(row.category_id, [...(itemsByCategory.get(row.category_id) ?? []), item]);
    }

    const categories = ((categoriesResult.data ?? []) as CategoryRow[]).map((category) => ({
      ...category,
      display_order: Number(category.display_order),
      items: itemsByCategory.get(category.id) ?? [],
    }));
    if (!includeCashierOnly) return categories;
    const listed = new Set<string>();
    for (const row of (itemsResult.data ?? []) as ItemRow[]) {
      listed.add(normalizeName(row.name_ar));
      listed.add(normalizeName(row.name_en));
    }
    return addCashierOnlyProducts(categories, cashierRows, listed);
}
type CashierProduct = {
  id: string;
  name: string;
  name_ar: string | null;
  base_price: number;
  is_available: boolean | null;
  track_stock: boolean | null;
  recipe: { product_id: string }[] | null;
  image_url: string | null;
  display_order: number | null;
  category: { name: string | null; name_ar: string | null } | null;
  sizes: { id: string; name: string; name_ar: string | null; price_delta: number; is_active: boolean | null; display_order: number | null }[];
};

/**
 * Active cashier products, read on the server only (products are not public). If the server key is
 * missing or the read fails, the QR menu keeps its own list and prices.
 */
async function activeCashierProducts(): Promise<CashierProduct[]> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("products")
      .select(
        "id, name, name_ar, base_price, is_available, track_stock, image_url, display_order, recipe:product_recipes(product_id), category:categories(name, name_ar), sizes:product_sizes(id, name, name_ar, price_delta, is_active, display_order)",
      )
      .eq("is_active", true);
    if (error) throw error;
    return (data ?? []) as unknown as CashierProduct[];
  } catch (e) {
    console.error("[menu] cashier products unavailable, using menu list and prices", e);
    return [];
  }
}

/** Cashier price and availability keyed by normalized Arabic name. */
function cashierPricesByName(rows: CashierProduct[]): Map<string, { price: number; available: boolean }> {
  const out = new Map<string, { price: number; available: boolean }>();
  const ambiguous = new Set<string>();
  for (const p of rows) {
    if (!p.name_ar) continue;
    const key = normalizeName(p.name_ar);
    if (out.has(key)) ambiguous.add(key);
    out.set(key, { price: Number(p.base_price), available: p.is_available !== false });
  }
  // Two cashier products share this name (e.g. hot and iced): we can't tell which one the menu means.
  for (const key of ambiguous) out.delete(key);
  return out;
}

/**
 * Appends cashier products the QR list does not have, under the QR section with the same Arabic name
 * as their cashier category (or a "new on the menu" section when none matches).
 */
async function addCashierOnlyProducts(
  categories: SoftOpeningCategory[],
  rows: CashierProduct[],
  listed: Set<string>,
): Promise<SoftOpeningCategory[]> {
  const missing = rows.filter((p) => {
    const keys = [normalizeName(p.name), normalizeName(p.name_ar ?? "")].filter(Boolean);
    // Only what the cashier can actually sell: no recipe on a stock-tracked product blocks it at the till.
    const sellable = sellableAtCashier(p, (p.recipe ?? []).length > 0);
    return isQrMenuCandidate(p) && sellable && keys.every((k) => !listed.has(k));
  });
  if (missing.length === 0) return categories;

  const photos = await signProductPhotos(missing.map((p) => p.image_url).filter((u): u is string => Boolean(u)));
  const byName = new Map(categories.map((c) => [normalizeName(c.name_ar), c]));
  const extra: SoftOpeningCategory = { id: "cashier-new", slug: "new", name_ar: "جديد في المنيو", name_en: "New on the menu", display_order: 9999, items: [] };

  missing.sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0));
  for (const p of missing) {
    const home = byName.get(normalizeName(p.category?.name_ar ?? "")) ?? extra;
    const base = Number(p.base_price);
    const nameAr = p.name_ar?.trim() || p.name;
    home.items.push({
      id: p.id,
      category_id: home.id,
      slug: p.id,
      name_ar: nameAr,
      name_en: p.name,
      price: base,
      image_key: "",
      image_url: p.image_url ? (photos.get(p.image_url) ?? null) : null,
      display_order: 10_000 + Number(p.display_order ?? 0),
      serve_type: "none",
      is_available: p.is_available !== false,
      variants: withBaseSize(p.id, base, (p.sizes ?? []).filter((s) => s.is_active !== false))
        .sort((a, b) => a.display_order - b.display_order),
      addons: [],
    });
  }
  return extra.items.length > 0 ? [...categories, extra] : categories;
}

/**
 * Sizes on the QR menu, matching the cashier: when every size is an upgrade (none at +0), the base
 * price is still sold as "Single", so it is listed first.
 */
function withBaseSize(productId: string, base: number, sizes: CashierProduct["sizes"]) {
  const list = sizes.map((s) => ({
    id: s.id,
    key: s.id,
    name_ar: s.name_ar?.trim() || s.name,
    name_en: s.name,
    price: base + Number(s.price_delta ?? 0),
    display_order: Number(s.display_order ?? 0),
  }));
  if (list.length === 0 || sizes.some((s) => Number(s.price_delta) === 0)) return list;
  return [{ id: `${productId}-base`, key: "single", name_ar: "سينجل", name_en: "Single", price: base, display_order: -1 }, ...list];
}

/** Product photos live in a private bucket, so sign them for guests (6 hours, like the branch menu). */
async function signProductPhotos(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const toSign = Array.from(new Set(paths.filter((p) => !p.startsWith("http"))));
  for (const p of paths) if (p.startsWith("http")) out.set(p, p);
  if (toSign.length === 0) return out;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.storage.from("product-images").createSignedUrls(toSign, 60 * 60 * 6);
    for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  } catch (e) {
    console.error("[menu] product photos unavailable", e);
  }
  return out;
}

export type MenuOffer = {
  id: string;
  title: string;
  offer_price: number;
  base_price: number;
  product_name: string | null;
  product_name_ar: string | null;
  ends_at: string | null;
};

/** Offers approved on the offers page, shown at the top of the public menu. Empty if none or not set up yet. */
export const getMenuOffers = createServerFn({ method: "GET" }).handler(async (): Promise<MenuOffer[]> => {
  const client = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.rpc("public_menu_offers" as never);
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((row) => ({
    id: String(row["id"]),
    title: String(row["title"] ?? ""),
    offer_price: Number(row["offer_price"] ?? 0),
    base_price: Number(row["base_price"] ?? 0),
    product_name: (row["product_name"] as string | null) ?? null,
    product_name_ar: (row["product_name_ar"] as string | null) ?? null,
    ends_at: (row["ends_at"] as string | null) ?? null,
  }));
});

/** Music and background photos the owner uploaded for the public menu (settings key "qr_menu_media"). */
/** `space`: the owner's 3D space look (same switch as the floor, in settings "floor_tables"). */
export type MenuMedia = { music: string | null; backgrounds: string[]; space?: boolean };

export const getMenuMedia = createServerFn({ method: "GET" }).handler(async (): Promise<MenuMedia> => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", "qr_menu_media")
      .is("branch_id", null)
      .limit(1)
      .maybeSingle();
    const value = (data?.value ?? {}) as { music?: string | null; backgrounds?: string[] };
    const { data: floor } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", "floor_tables")
      .is("branch_id", null)
      .limit(1)
      .maybeSingle();
    const space = (floor?.value as { space?: unknown } | null)?.space === true;
    const paths = [value.music, ...(value.backgrounds ?? [])].filter((p): p is string => Boolean(p));
    if (paths.length === 0) return { music: null, backgrounds: [], space };
    const signed = await signProductPhotos(paths);
    return {
      music: value.music ? (signed.get(value.music) ?? null) : null,
      backgrounds: (value.backgrounds ?? []).map((p) => signed.get(p)).filter((u): u is string => Boolean(u)),
      space,
    };
  } catch (e) {
    console.error("[menu] media unavailable", e);
    return { music: null, backgrounds: [] };
  }
});
