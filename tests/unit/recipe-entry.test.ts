import assert from "node:assert/strict";
import { test } from "node:test";

import {
  displayQty,
  entryUnits,
  lineStockQty,
  packUnitCost,
  storedRecipeLines,
} from "../../src/lib/recipe-units.ts";
import { bulkFactor, bulkUnit, matchSheetRows } from "../../src/lib/stock-excel.ts";
import { openingLines } from "../../src/modules/supply/opening-lines.ts";

test("recipe quantities can be typed in kilos / litres and are stored in the stock unit", () => {
  assert.deepEqual(entryUnits("g"), ["g", "kg"]);
  assert.deepEqual(entryUnits("ml"), ["ml", "l"]);
  assert.deepEqual(entryUnits("pcs"), ["pcs"]);
  assert.equal(lineStockQty("0.25", "l", "ml"), 250);
  assert.equal(lineStockQty("18", "g", "g"), 18);
  assert.equal(lineStockQty("", "g", "g"), 0);
  assert.equal(displayQty(250, "l", "ml"), "0.25");
  assert.equal(displayQty(18, "", "g"), "18");
});

test("a pack price gives the cost of one stock unit", () => {
  assert.equal(packUnitCost(350, 1000), 0.35);
  assert.equal(packUnitCost("", 1000), 0);
  assert.equal(packUnitCost(350, 0), 0);
});

test("stored recipe lines drop blanks, convert units and merge the same material", () => {
  const unitOf = (id: string) => ({ coffee: "g", milk: "ml", cup: "pcs" })[id] ?? "";
  const lines = storedRecipeLines(
    [
      { item_id: "coffee", quantity: "8", unit: "g" },
      { item_id: "milk", quantity: "0.2", unit: "l" },
      { item_id: "coffee", quantity: "10", unit: "g" },
      { item_id: "cup", quantity: "1", unit: "pcs" },
      { item_id: "", quantity: "5", unit: "" },
      { item_id: "cup", quantity: "0", unit: "pcs" },
    ],
    unitOf,
  );
  assert.deepEqual(lines, [
    { item_id: "coffee", quantity: 18, unit: "g" },
    { item_id: "milk", quantity: 200, unit: "l" },
    { item_id: "cup", quantity: 1, unit: "pcs" },
  ]);
});

const items = [
  { id: "m", name: "Milk", name_ar: "لبن", unit: "ml", cost_per_unit: 0.046, is_active: true },
  { id: "c", name: "Cups", name_ar: "أكواب", unit: "pcs", cost_per_unit: 2, is_active: true },
];

test("opening stock typed in litres is sent in ml at cost per ml", () => {
  assert.equal(bulkUnit("ml"), "l");
  assert.equal(bulkUnit("g"), "kg");
  assert.equal(bulkFactor("pcs"), 1);
  const factor = (i: { unit: string }) => bulkFactor(i.unit);
  const lines = openingLines({ m: "12", c: "50" }, { m: "46" }, items, factor);
  assert.deepEqual(lines, [
    { item_id: "m", qty: 12000, unit_cost: 0.046 },
    { item_id: "c", qty: 50, unit_cost: 2 },
  ]);
  // Without a factor it behaves as before (stock units).
  assert.deepEqual(openingLines({ m: "500" }, {}, items), [
    { item_id: "m", qty: 500, unit_cost: 0.046 },
  ]);
});

test("sheet rows match materials by id, then by name, and report unknown names", () => {
  const r = matchSheetRows(
    [
      { id: "m", name: "anything", qty: "12", price: "" },
      { id: "", name: "اكواب", qty: "100", price: "2.5" },
      { id: "", name: "توت", qty: "1", price: "" },
      { id: "c", name: "أكواب", qty: "", price: "" },
    ],
    items,
  );
  assert.deepEqual(r.qty, { m: "12", c: "100" });
  assert.deepEqual(r.price, { c: "2.5" });
  assert.deepEqual(r.unmatched, ["توت"]);
});
