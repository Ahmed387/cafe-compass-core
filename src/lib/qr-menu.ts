import { isQrMenuCandidate, normalizeName } from "./menu-names";

import type {
  ServeType,
  SoftOpeningAddon,
  SoftOpeningCategory,
  SoftOpeningItem,
} from "./soft-opening-catalog";

/** An active cashier product as the QR menu reads it. */
export type MenuProduct = {
  id: string;
  name: string;
  name_ar: string | null;
  base_price: number | string;
  is_available: boolean | null;
  image_url: string | null;
  display_order: number | null;
  category_id: string | null;
  sizes: Array<{
    id: string;
    name: string;
    name_ar: string | null;
    price_delta: number | string;
    is_active: boolean | null;
    display_order: number | null;
  }>;
};

export type MenuCategory = {
  id: string;
  name: string;
  name_ar: string | null;
  display_order: number | null;
};

/** What the old QR catalog still adds to a product with the same name: its drawn photo, hot/cold and add-ons. */
export type MenuArt = { image_key: string; serve_type: ServeType; addons: SoftOpeningAddon[] };

const COLD_WORDS =
  /(آيس|ايس|مثلج|ice|iced|cold|frapp|فراب|smoothie|سموذي|موهيتو|mojito|milkshake|ميلك|عصير|juice|matcha|ماتشا)/i;
const HOT_WORDS =
  /(ساخن|hot|espresso|إسبريسو|اسبريسو|قهوه|قهوة|latte|لاتيه|كابتشينو|cappuccino|شاي|tea)/i;

/** Hot or cold for a product with no drawn photo, so it still gets the matching default cup or can. */
export function guessServeType(name: string, categoryName: string): ServeType {
  const text = `${name} ${categoryName}`;
  if (COLD_WORDS.test(text)) return "cold";
  if (HOT_WORDS.test(text)) return "hot";
  return "none";
}

const WORD_ALIASES: Record<string, string> = {
  ice: "iced",
  "7up": "seven up",
  amricano: "americano",
  yanson: "anise",
};

/** A product with no close photo borrows the nearest drink's photo, never a cup icon. */
const NEAREST: Array<[RegExp, string]> = [
  [/brownies? hot chocolate/i, "brownies-hot-chocolate"],
  [/cookies? hot chocolate/i, "cookies-hot-chocolate"],
  [/marshmallow hot chocolate/i, "marshmallow-hot-chocolate"],
  [/hot chocolate/i, "hot-chocolate"],
  [/hot chocolate/i, "hot-dark-mocha"],
  [/blackberry cold foam/i, "blackberry-cold-foam"],
  [/coconut cold foam/i, "coconut-cold-foam"],
  [/blueberry cloudy cake/i, "blueberry-cloudy-cake"],
  [/strawberry cloudy cake/i, "strawberry-cloudy-cake"],
  [/cloudy cake/i, "classic-cloudy-cake"],
  [/cloudy cake/i, "cheesecake"],
  [/nutella milkshake/i, "nutella-milkshake"],
  [/nutella milkshake/i, "chocolate-milkshake"],
  [/cherry cola/i, "cherry-cola"],
  [/cherry cola/i, "pepsi"],
  [/^frappe$/i, "classic-frappe"],
  [/^frappuccino$/i, "classic-frappuccino"],
  [/^macchiato single/i, "espresso-macchiato"],
  [/pineapple smoothie/i, "pineapple-smoothie"],
  [/pineapple smoothie/i, "pina-colada-smoothie"],
  [/avocado/i, "fresh-avocado"],
  [/lemon juice/i, "fresh-lemon"],
  [/passion mojito/i, "passion-fruit-mojito"],
  [/creamy v60/i, "v60-chemex"],
];

function words(text: string) {
  return text
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((w) => (WORD_ALIASES[w] ?? w).split(" "));
}

/**
 * The bundled realistic photo that best fits a product's English name, so every item on the QR
 * menu has a real-looking picture until the owner uploads one. Hot and iced versions follow the
 * product's category. Empty when nothing fits.
 */
export function matchPhotoKey(name: string, categoryName: string, keys: string[]): string {
  const available = new Set(keys);
  for (const [re, key] of NEAREST) if (re.test(name) && available.has(key)) return key;
  const own = new Set(words(name));
  const cat = categoryName.toLowerCase();
  // Hot or iced from the name, else from the category: a small bonus, never a penalty on the name.
  const temp = own.has("iced")
    ? "iced"
    : own.has("hot")
      ? "hot"
      : /\bice/.test(cat)
        ? "iced"
        : /\bhot/.test(cat)
          ? "hot"
          : "";
  const base = [...own].filter((w) => w !== "hot" && w !== "iced");
  let best = "";
  let bestScore = 2;
  for (const key of keys) {
    const kw = key.split("-");
    const core = kw.filter((w) => w !== "hot" && w !== "iced");
    const hit = core.filter((w) => own.has(w)).length;
    if (hit === 0) continue;
    const keyTemp = kw.includes("iced") ? "iced" : kw.includes("hot") ? "hot" : "";
    const tempScore = !keyTemp ? 0 : keyTemp === temp ? 1 : -3;
    const lead = base[0] && core.includes(base[0]) ? 0.1 : 0;
    const score = hit * 3 - (core.length - hit) * 2 - (base.length - hit) * 0.5 + tempScore + lead;
    if (score > bestScore) {
      best = key;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Sizes on the QR menu, matching the cashier: when every size is an upgrade (none at +0), the base
 * price is still sold as "Single", so it is listed first.
 */
export function menuSizes(productId: string, base: number, sizes: MenuProduct["sizes"]) {
  const active = sizes.filter((s) => s.is_active !== false);
  const list = active
    .map((s) => ({
      id: s.id,
      key: s.id,
      name_ar: s.name_ar?.trim() || s.name,
      name_en: s.name,
      price: base + Number(s.price_delta ?? 0),
      display_order: Number(s.display_order ?? 0),
    }))
    .sort((a, b) => a.display_order - b.display_order);
  if (list.length === 0 || active.some((s) => Number(s.price_delta) === 0)) return list;
  return [
    {
      id: `${productId}-base`,
      key: "single",
      name_ar: "سينجل",
      name_en: "Single",
      price: base,
      display_order: -1,
    },
    ...list,
  ];
}

/**
 * The public QR menu built from the cashier's own products: one catalog, so a product added or
 * re-priced at the cashier shows on the QR menu straight away. The old QR list only lends its drawn
 * photos and add-ons to products with the same name.
 */
export function buildProductMenu(
  products: MenuProduct[],
  categories: MenuCategory[],
  art: Map<string, MenuArt>,
  photos: Map<string, string>,
  photoKeys: string[] = [],
): SoftOpeningCategory[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const other: MenuCategory = {
    id: "other",
    name: "More",
    name_ar: "أصناف أخرى",
    display_order: 9999,
  };
  const groups = new Map<string, { category: MenuCategory; items: SoftOpeningItem[] }>();

  const listed = products
    .filter((p) => isQrMenuCandidate(p))
    .sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0));
  const shown = new Set<string>();
  for (const p of listed) {
    const category = (p.category_id && byId.get(p.category_id)) || other;
    // Safety net for old duplicates: the same product name shows once per section.
    const nameKey = `${category.id}|${normalizeName(p.name).toLowerCase()}|${normalizeName(p.name_ar ?? "").toLowerCase()}`;
    if (shown.has(nameKey)) continue;
    shown.add(nameKey);
    const nameAr = p.name_ar?.trim() || p.name;
    const own = art.get(normalizeName(nameAr)) ?? art.get(normalizeName(p.name));
    const base = Number(p.base_price);
    const item: SoftOpeningItem = {
      id: p.id,
      category_id: category.id,
      slug: p.id,
      name_ar: nameAr,
      name_en: p.name,
      price: base,
      image_key: own?.image_key || matchPhotoKey(p.name, category.name, photoKeys),
      image_url: p.image_url ? (photos.get(p.image_url) ?? null) : null,
      display_order: Number(p.display_order ?? 0),
      serve_type:
        own?.serve_type ??
        guessServeType(`${p.name} ${nameAr}`, `${category.name} ${category.name_ar ?? ""}`),
      is_available: p.is_available !== false,
      variants: menuSizes(p.id, base, p.sizes ?? []),
      addons: own?.addons ?? [],
    };
    const group = groups.get(category.id) ?? { category, items: [] };
    group.items.push(item);
    groups.set(category.id, group);
  }

  return Array.from(groups.values())
    .sort((a, b) => Number(a.category.display_order ?? 0) - Number(b.category.display_order ?? 0))
    .map(({ category, items }) => ({
      id: category.id,
      slug: `c-${category.id}`,
      name_ar: category.name_ar?.trim() || category.name,
      name_en: category.name,
      display_order: Number(category.display_order ?? 0),
      items,
    }));
}
