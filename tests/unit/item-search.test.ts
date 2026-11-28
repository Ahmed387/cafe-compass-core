import assert from "node:assert/strict";
import { test } from "node:test";

import { itemMatches, searchKey } from "../../src/lib/item-search.ts";

const sugar = { id: "1", name: "Sugar", name_ar: "سكر أبيض", unit: "kg" };
const coffee = { id: "2", name: "Coffee beans", name_ar: "قهوة محمصة", unit: "kg" };

test("item search folds Arabic letter variants and case", () => {
  assert.equal(searchKey("  قهوة  "), "قهوه");
  assert.ok(itemMatches(coffee, "قهوه"));
  assert.ok(itemMatches(sugar, "ابيض"));
  assert.ok(itemMatches(coffee, "COFFEE"));
});

test("item search needs every typed word, in either language", () => {
  assert.ok(itemMatches(coffee, "coffee محمصه"));
  assert.ok(!itemMatches(coffee, "coffee سكر"));
  assert.ok(itemMatches(sugar, ""));
});
