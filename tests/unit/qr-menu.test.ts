import { test } from "node:test";
import assert from "node:assert/strict";

import { buildProductMenu, guessServeType, menuSizes, type MenuProduct } from "../../src/lib/qr-menu.ts";

const product = (over: Partial<MenuProduct>): MenuProduct => ({
  id: "p1", name: "Latte", name_ar: "لاتيه", base_price: 80, is_available: true, image_url: null,
  display_order: 1, category_id: "c1", sizes: [], ...over,
});

test("a new cashier product shows on the QR menu with its current price", () => {
  const menu = buildProductMenu(
    [product({}), product({ id: "p2", name: "New Drink", name_ar: "مشروب جديد", base_price: 95, category_id: null })],
    [{ id: "c1", name: "Hot", name_ar: "ساخن", display_order: 1 }],
    new Map(),
    new Map(),
  );
  assert.equal(menu.length, 2);
  assert.equal(menu[0].name_ar, "ساخن");
  assert.equal(menu[0].items[0].price, 80);
  assert.equal(menu[1].name_ar, "أصناف أخرى");
  assert.equal(menu[1].items[0].price, 95);
});

test("the serve-in-can add-on product never shows as its own item", () => {
  const menu = buildProductMenu([product({ id: "can", name: "can", name_ar: "can" })], [], new Map(), new Map());
  assert.equal(menu.length, 0);
});

test("an uploaded photo is used when signed", () => {
  const menu = buildProductMenu([product({ image_url: "a.jpg" })], [], new Map(), new Map([["a.jpg", "https://signed/a.jpg"]]));
  assert.equal(menu[0].items[0].image_url, "https://signed/a.jpg");
});

test("sizes that are all upgrades still list the base as Single", () => {
  const list = menuSizes("p1", 50, [{ id: "d", name: "Double", name_ar: "دبل", price_delta: 25, is_active: true, display_order: 1 }]);
  assert.deepEqual(list.map((s) => [s.name_ar, s.price]), [["سينجل", 50], ["دبل", 75]]);
});

test("cold drinks get a cold default cup", () => {
  assert.equal(guessServeType("Iced Latte", ""), "cold");
  assert.equal(guessServeType("Espresso", ""), "hot");
});
