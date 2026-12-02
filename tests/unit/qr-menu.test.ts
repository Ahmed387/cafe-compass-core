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

test("every product gets the closest realistic photo, hot or iced by its category", async () => {
  const { matchPhotoKey } = await import("../../src/lib/qr-menu.ts");
  const keys = ["hot-latte", "iced-latte", "spanish-latte", "hot-dark-mocha", "cheesecake", "chocolate-milkshake", "pepsi", "hot-americano", "iced-americano"];
  assert.equal(matchPhotoKey("Latte", "Hot Coffee & Espresso Bar", keys), "hot-latte");
  assert.equal(matchPhotoKey("Iced Latte", "ICE COFFEE", keys), "iced-latte");
  assert.equal(matchPhotoKey("Americano", "Hot Coffee", keys), "hot-americano");
  assert.equal(matchPhotoKey("MARSHMALLOW HOT CHOCOLATE", "Hot Coffee", keys), "hot-dark-mocha");
  const withOwn = [...keys, "hot-chocolate", "brownies-hot-chocolate", "cookies-hot-chocolate", "marshmallow-hot-chocolate"];
  assert.equal(matchPhotoKey("MARSHMALLOW HOT CHOCOLATE", "Hot Coffee", withOwn), "marshmallow-hot-chocolate");
  assert.equal(matchPhotoKey("BROWNIES HOT CHOCOLATE", "Hot Coffee", withOwn), "brownies-hot-chocolate");
  assert.equal(matchPhotoKey("COOKIES HOT CHOCOLATE", "Hot Coffee", withOwn), "cookies-hot-chocolate");
  assert.equal(matchPhotoKey("TIRAMISU HOT CHOCOLATE", "Hot Coffee", withOwn), "hot-chocolate");
  assert.equal(matchPhotoKey("Hot Chocolate", "Hot Coffee", withOwn), "hot-chocolate");
  const all = [...withOwn, "classic-cloudy-cake", "blueberry-cloudy-cake", "strawberry-cloudy-cake", "nutella-milkshake", "cherry-cola", "pineapple-smoothie"];
  assert.equal(matchPhotoKey("BLUEBERRY CLOUDY CAKE", "Desserts", all), "blueberry-cloudy-cake");
  assert.equal(matchPhotoKey("STRAWBERRY CLOUDY CAKE", "Desserts", all), "strawberry-cloudy-cake");
  assert.equal(matchPhotoKey("CLASSIC CLOUDY CAKE", "Desserts", all), "classic-cloudy-cake");
  assert.equal(matchPhotoKey("Nutella Milkshake", "Milkshakes", all), "nutella-milkshake");
  assert.equal(matchPhotoKey("Cherry Cola", "Soft Drinks", all), "cherry-cola");
  assert.equal(matchPhotoKey("Pineapple Smoothie", "Smoothies", all), "pineapple-smoothie");
  assert.equal(matchPhotoKey("STRAWBERRY CLOUDY CAKE", "Desserts", keys), "cheesecake");
  assert.equal(matchPhotoKey("Cherry Cola", "MOJITO", keys), "pepsi");
  assert.equal(matchPhotoKey("Something New", "Other", keys), "");
});
