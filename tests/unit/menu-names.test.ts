import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeName } from "../../src/lib/menu-names.ts";

test("matches names that differ only in spacing or letter forms", () => {
  assert.equal(normalizeName("  إسبريسو   دبل "), normalizeName("اسبريسو دبل"));
  assert.equal(normalizeName("قهوة تركي"), normalizeName("قهوه تركي"));
  assert.equal(normalizeName("شاي بالنعناع"), "شاي بالنعناع");
});

test("keeps different products apart", () => {
  assert.notEqual(normalizeName("لاتيه"), normalizeName("لاتيه ساخن"));
});

test("every priced cashier product goes on the QR menu except the can surcharge", async () => {
  const { isQrMenuCandidate } = await import("../../src/lib/menu-names.ts");
  assert.equal(isQrMenuCandidate({ name: "Vanilla Cold Brew", name_ar: "Vanilla Cold Brew", base_price: "180.00" }), true);
  assert.equal(isQrMenuCandidate({ name: "can", name_ar: "can", base_price: 30 }), false);
  assert.equal(isQrMenuCandidate({ name: "Can", name_ar: null, base_price: 30 }), false);
  assert.equal(isQrMenuCandidate({ name: "Water", name_ar: "مياه", base_price: 0 }), false);
});

test("a stock-tracked product needs a recipe before the cashier (and QR) can sell it", async () => {
  const { sellableAtCashier } = await import("../../src/lib/menu-names.ts");
  assert.equal(sellableAtCashier({ track_stock: true }, false), false);
  assert.equal(sellableAtCashier({ track_stock: true }, true), true);
  assert.equal(sellableAtCashier({ track_stock: false }, false), true);
  assert.equal(sellableAtCashier({}, false), false);
});
