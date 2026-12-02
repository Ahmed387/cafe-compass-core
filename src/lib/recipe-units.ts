import { fromStockUnit, toStockUnit } from "@/modules/supply/units";

/**
 * Units a recipe or stock line may be typed in for an item kept in `stockUnit`.
 * Grams can be typed as kilos and millilitres as litres; pieces stay pieces.
 * Example: milk is stocked in ml, so "0.25 l" and "250 ml" are the same line.
 */
export function entryUnits(stockUnit: string): string[] {
  const u = (stockUnit ?? "").trim().toLowerCase();
  if (u === "g" || u === "gm" || u === "gram" || u === "kg") return ["g", "kg"];
  if (u === "ml" || u === "l" || u === "liter") return ["ml", "l"];
  return [stockUnit];
}

/** Quantity typed in `unit`, converted to the item's stock unit (what stock deducts). */
export function lineStockQty(qty: string | number, unit: string, stockUnit: string): number {
  const n = Number(qty);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return toStockUnit(n, unit || stockUnit, stockUnit);
}

/** A stored stock-unit quantity shown in `unit`, rounded so 0.1 + 0.2 noise never shows. */
export function displayQty(stockQty: number | string, unit: string, stockUnit: string): string {
  const n = Number(stockQty);
  if (!Number.isFinite(n)) return "";
  return String(Math.round(fromStockUnit(n, unit || stockUnit, stockUnit) * 10000) / 10000);
}

/** Cost of one stock unit from a pack: 1000 g bought for 350 → 0.35 per g. */
export function packUnitCost(packPrice: string | number, packSize: string | number): number {
  const price = Number(packPrice);
  const size = Number(packSize);
  if (!Number.isFinite(price) || !Number.isFinite(size) || price < 0 || size <= 0) return 0;
  return Math.round((price / size) * 1_000_000) / 1_000_000;
}

export type TypedRecipeLine = { item_id: string; quantity: string; unit: string };
export type StoredRecipeLine = { item_id: string; quantity: number; unit: string };

/**
 * Recipe lines ready to store: empty rows dropped, quantities converted to the stock unit, and the
 * same material typed twice merged into one line (8 g + 10 g of coffee → 18 g).
 * The unit kept is the one typed first, so the recipe reads back the way the owner wrote it.
 */
export function storedRecipeLines(
  rows: TypedRecipeLine[],
  stockUnitOf: (itemId: string) => string,
): StoredRecipeLine[] {
  const merged = new Map<string, StoredRecipeLine>();
  for (const row of rows) {
    if (!row.item_id) continue;
    const stockUnit = stockUnitOf(row.item_id);
    const qty = lineStockQty(row.quantity, row.unit, stockUnit);
    if (qty <= 0) continue;
    const prev = merged.get(row.item_id);
    if (prev) prev.quantity = Math.round((prev.quantity + qty) * 1e6) / 1e6;
    else
      merged.set(row.item_id, {
        item_id: row.item_id,
        quantity: Math.round(qty * 1e6) / 1e6,
        unit: row.unit || stockUnit,
      });
  }
  return [...merged.values()];
}
