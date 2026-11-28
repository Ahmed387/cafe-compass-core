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
export function isQrMenuCandidate(p: { name: string; name_ar: string | null; base_price: number | string }) {
  const keys = [p.name, p.name_ar ?? ""].map((n) => normalizeName(n).toLowerCase()).filter(Boolean);
  return Number(p.base_price) > 0 && !keys.some((k) => NOT_A_MENU_ITEM.has(k));
}
