export type OpeningItem = { id: string; unit: string; cost_per_unit: number | string | null };

export type OpeningLine = { item_id: string; qty: number; unit_cost: number };

/**
 * Lines worth sending: a positive quantity, and a cost that is a number (0 when left empty).
 * `factorOf` is how many stock units one typed unit holds (1000 when typing kilos for an item kept in
 * grams); the RPC always receives stock units, so 12 l of milk is sent as 12000 ml at cost per ml.
 */
export function openingLines<T extends OpeningItem>(
  qty: Record<string, string>,
  cost: Record<string, string>,
  items: T[],
  factorOf: (item: T) => number = () => 1,
): OpeningLine[] {
  return items
    .map((i) => {
      const f = factorOf(i);
      return {
        item_id: i.id,
        qty: Math.round(Number(qty[i.id] ?? 0) * f * 1e6) / 1e6,
        unit_cost:
          cost[i.id] === undefined || cost[i.id] === ""
            ? Number(i.cost_per_unit ?? 0)
            : Math.round((Number(cost[i.id]) / f) * 1e6) / 1e6,
      };
    })
    .filter(
      (l) =>
        Number.isFinite(l.qty) && l.qty > 0 && Number.isFinite(l.unit_cost) && l.unit_cost >= 0,
    );
}
