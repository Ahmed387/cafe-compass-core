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
