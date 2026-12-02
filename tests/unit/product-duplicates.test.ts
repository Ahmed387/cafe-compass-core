import assert from "node:assert/strict";
import { test } from "node:test";

import { duplicateProduct } from "../../src/lib/menu-names.ts";
import { buildProductMenu } from "../../src/lib/qr-menu.ts";

const existing = [
  { id: "1", name: "Spanish Latte", name_ar: "سبانش لاتيه", category_id: "hot" },
  { id: "2", name: "V60", name_ar: null, category_id: "hot" },
];

test("a new product with a name already in use is caught, in Arabic or English", () => {
  assert.equal(
    duplicateProduct({ name: "spanish  latte", name_ar: null, category_id: "hot" }, existing)?.id,
    "1",
  );
  assert.equal(
    duplicateProduct({ name: "X", name_ar: "سبانش لاتيه", category_id: "hot" }, existing)?.id,
    "1",
  );
  assert.equal(
    duplicateProduct({ name: "Cold Brew", name_ar: "كولد برو", category_id: "hot" }, existing),
    undefined,
  );
});

test("the same name in another category is allowed (hot and iced)", () => {
  assert.equal(
    duplicateProduct(
      { name: "Iced Spanish Latte", name_ar: "سبانش لاتيه", category_id: "iced" },
      existing,
    ),
    undefined,
  );
});

test("editing a product does not clash with itself", () => {
  assert.equal(
    duplicateProduct({ id: "2", name: "V60", name_ar: null, category_id: "hot" }, existing),
    undefined,
  );
});

test("a new priced product shows on the QR menu, and an old duplicate shows once", () => {
  const cats = [{ id: "c", name: "Coffee", name_ar: "قهوة", display_order: 1 }];
  const p = (id: string, name: string, price: number) => ({
    id,
    name,
    name_ar: null,
    base_price: price,
    is_available: true,
    image_url: null,
    display_order: 1,
    category_id: "c",
    sizes: [],
  });
  const menu = buildProductMenu(
    [p("a", "Cold Brew", 85), p("b", "Cold Brew", 85), p("c", "V60", 0)] as never,
    cats,
    new Map(),
    new Map(),
  );
  assert.deepEqual(
    menu[0]!.items.map((i) => i.name_en),
    ["Cold Brew"],
  );
});
