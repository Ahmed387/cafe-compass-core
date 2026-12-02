/**
 * The QR menu and the cashier catalog name the same product with small spelling differences
 * (spaces, hamza forms, ta marbuta). Compare names through this so they still match.
 */
export function normalizeName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

/** Cashier items that are not menu dishes of their own: the can is the "serve in a can" surcharge. */
const NOT_A_MENU_ITEM = new Set(["can"]);

/** An active cashier product the QR menu shows even when its own list does not have it. */
export function isQrMenuCandidate(p: {
  name: string;
  name_ar: string | null;
  base_price: number | string;
}) {
  const keys = [p.name, p.name_ar ?? ""].map((n) => normalizeName(n).toLowerCase()).filter(Boolean);
  return Number(p.base_price) > 0 && !keys.some((k) => NOT_A_MENU_ITEM.has(k));
}

/**
 * The cashier refuses a product that tracks stock but has no recipe (it can't deduct anything),
 * so such a product is not sellable until a recipe is added or stock tracking is turned off.
 */
export function sellableAtCashier(p: { track_stock?: boolean | null }, hasRecipe: boolean) {
  return hasRecipe || p.track_stock === false;
}

/**
 * The active product in the same category that already uses one of these names (Arabic or English), if any.
 * Spaces and case don't count. Other categories may reuse a name (hot and iced "دارك موكا").
 */
export function duplicateProduct<
  T extends { id: string; name: string; name_ar: string | null; category_id: string | null },
>(
  candidate: {
    id?: string | undefined;
    name: string;
    name_ar: string | null;
    category_id: string | null;
  },
  existing: T[],
): T | undefined {
  const key = (n: string | null) => normalizeName(n ?? "").toLowerCase();
  const wanted = new Set([key(candidate.name), key(candidate.name_ar)].filter(Boolean));
  return existing.find(
    (p) =>
      p.id !== candidate.id &&
      (p.category_id ?? null) === (candidate.category_id ?? null) &&
      [key(p.name), key(p.name_ar)].some((k) => k && wanted.has(k)),
  );
}
