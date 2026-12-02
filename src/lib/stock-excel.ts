import { searchKey } from "@/lib/item-search";

/**
 * Raw materials are stocked per gram / ml / piece, but bought and counted per kilo / litre / piece.
 * The opening-stock screen and its Excel sheet use the bigger unit so people type "12" litres of
 * milk, not 12000 ml.
 */
export function bulkUnit(stockUnit: string): string {
  const u = (stockUnit ?? "").trim().toLowerCase();
  if (u === "g" || u === "gm" || u === "gram") return "kg";
  if (u === "ml") return "l";
  return stockUnit;
}

/** How many stock units one bulk unit holds: 1 kg = 1000 g, 1 l = 1000 ml, 1 piece = 1 piece. */
export function bulkFactor(stockUnit: string): number {
  return bulkUnit(stockUnit) === stockUnit ? 1 : 1000;
}

export type SheetItem = {
  id: string;
  name: string;
  name_ar: string | null;
  unit: string;
  cost_per_unit: number | string | null;
};

/** One filled row read back from the sheet: quantity and price per bulk unit (kg / l / piece). */
export type SheetRow = { id: string; name: string; qty: string; price: string };

/**
 * Matches rows read from the sheet to raw materials: by the hidden id first, then by name, so a sheet
 * someone retyped by hand still works. Rows with nothing typed are skipped; names that match no
 * material are returned so the screen can list them.
 */
export function matchSheetRows(rows: SheetRow[], items: SheetItem[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const byName = new Map<string, SheetItem>();
  for (const i of items) {
    for (const n of [i.name, i.name_ar]) if (n) byName.set(searchKey(n), i);
  }
  const qty: Record<string, string> = {};
  const price: Record<string, string> = {};
  const unmatched: string[] = [];
  for (const row of rows) {
    const q = String(row.qty ?? "").trim();
    const p = String(row.price ?? "").trim();
    if (!q && !p) continue;
    const item =
      byId.get(String(row.id ?? "").trim()) ?? byName.get(searchKey(String(row.name ?? "")));
    if (!item) {
      if (row.name) unmatched.push(String(row.name));
      continue;
    }
    if (q && Number.isFinite(Number(q)) && Number(q) >= 0) qty[item.id] = q;
    if (p && Number.isFinite(Number(p)) && Number(p) >= 0) price[item.id] = p;
  }
  return { qty, price, unmatched };
}

const HEADER_FILL = "FF0F766E";
const UNIT_AR: Record<string, string> = { kg: "كيلو", l: "لتر", pcs: "قطعة", piece: "قطعة" };

function download(buffer: ArrayBuffer, fileName: string) {
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A sheet of every raw material with empty "quantity" and "price" columns to fill and upload back. */
export async function downloadMaterialsSheet(items: SheetItem[], stockOf: (id: string) => number) {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("الخامات", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
  });
  ws.columns = [
    { header: "id", key: "id", width: 8, hidden: true },
    { header: "الخامة", key: "name", width: 32 },
    { header: "الوحدة", key: "unit", width: 10 },
    { header: "الرصيد الحالي", key: "have", width: 14 },
    { header: "السعر الحالي للوحدة", key: "now", width: 18 },
    { header: "الكمية الموجودة (اكتبها)", key: "qty", width: 24 },
    { header: "سعر الوحدة (اكتبه لو اتغير)", key: "price", width: 26 },
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  for (const i of items) {
    const f = bulkFactor(i.unit);
    ws.addRow({
      id: i.id,
      name: i.name_ar || i.name,
      unit: UNIT_AR[bulkUnit(i.unit)] ?? bulkUnit(i.unit),
      have: Math.round((stockOf(i.id) / f) * 1000) / 1000,
      now: Math.round(Number(i.cost_per_unit ?? 0) * f * 100) / 100,
      qty: null,
      price: null,
    });
  }
  for (const col of ["qty", "price"]) {
    ws.getColumn(col).eachCell((cell, row) => {
      if (row > 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF9C3" } };
    });
  }
  const buffer = await wb.xlsx.writeBuffer();
  download(buffer as ArrayBuffer, `خامات-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

const cellText = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && v !== null && "result" in v)
    return String((v as { result: unknown }).result ?? "");
  if (typeof v === "object" && v !== null && "richText" in v)
    return ((v as { richText: Array<{ text: string }> }).richText ?? [])
      .map((r) => r.text)
      .join("");
  return String(v);
};

/** Reads a sheet made by `downloadMaterialsSheet` (columns found by their header text). */
export async function readMaterialsSheet(file: File): Promise<SheetRow[]> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const cols: { id?: number; name?: number; qty?: number; price?: number } = {};
  ws.getRow(1).eachCell((cell, col) => {
    const h = cellText(cell.value).trim();
    if (h === "id") cols.id = col;
    else if (h.startsWith("الخامة")) cols.name = col;
    else if (h.startsWith("الكمية")) cols.qty = col;
    else if (h.startsWith("سعر الوحدة")) cols.price = col;
  });
  const { id: idCol, name: nameCol, qty: qtyCol, price: priceCol } = cols;
  if (!nameCol || (!qtyCol && !priceCol))
    throw new Error("الشيت مش بنفس شكل شيت الخامات. نزّل الشيت من الزرار واملاه.");
  const rows: SheetRow[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    rows.push({
      id: idCol ? cellText(row.getCell(idCol).value) : "",
      name: cellText(row.getCell(nameCol).value),
      qty: qtyCol ? cellText(row.getCell(qtyCol).value) : "",
      price: priceCol ? cellText(row.getCell(priceCol).value) : "",
    });
  });
  return rows;
}

export type RecipeExportRow = {
  product: string;
  category: string;
  price: number;
  material: string;
  /** Empty for a product with no recipe yet: the row is a blank to fill in. */
  qty: number | "";
  unit: string;
  cost: number | "";
};

/** Every recipe in one sheet, one line per ingredient, for review or printing. */
export async function downloadRecipesSheet(rows: RecipeExportRow[], includeCost = true) {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("الوصفات", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
  });
  ws.columns = [
    { header: "الصنف", key: "product", width: 28 },
    { header: "القسم", key: "category", width: 22 },
    { header: "سعر البيع", key: "price", width: 12 },
    { header: "الخامة", key: "material", width: 28 },
    { header: "الكمية", key: "qty", width: 10 },
    { header: "الوحدة", key: "unit", width: 10 },
    ...(includeCost ? [{ header: "تكلفة الخامة", key: "cost", width: 14 }] : []),
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  for (const r of rows) ws.addRow(r);
  const buffer = await wb.xlsx.writeBuffer();
  download(buffer as ArrayBuffer, `وصفات-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/** Arabic or English unit written in a recipe sheet → unit code. Empty means "the material's own unit". */
const UNIT_WORDS: Record<string, string> = {
  جم: "g",
  جرام: "g",
  g: "g",
  gm: "g",
  gram: "g",
  كجم: "kg",
  كيلو: "kg",
  kg: "kg",
  مل: "ml",
  مللي: "ml",
  ml: "ml",
  لتر: "l",
  l: "l",
  liter: "l",
  قطعة: "pcs",
  قطعه: "pcs",
  pcs: "pcs",
  piece: "pcs",
};

export type RecipeSheetRow = {
  product: string;
  price: string;
  material: string;
  qty: string;
  unit: string;
};
export type RecipePlan = {
  product_id: string;
  product: string;
  /** New sale price when the sheet has one that differs from the current price. */
  price: number | null;
  lines: Array<{ item_id: string; material: string; quantity: number; unit: string }>;
};

type PlanProduct = {
  id: string;
  name: string;
  name_ar: string | null;
  base_price: number | string;
};
type PlanItem = { id: string; name: string; name_ar: string | null; unit: string };

/**
 * Turns a filled recipe sheet into one recipe per product. Rows are matched to products and raw
 * materials by name (Arabic or English, ignoring hamza/ta-marbuta spelling). A product whose rows all
 * have no material is left alone, so an untouched template row never wipes a recipe.
 * Example: "لاتيه | بن | 18 | جم" + "لاتيه | لبن | 0.2 | لتر" → لاتيه = 18 g coffee + 200 ml milk.
 */
export function planRecipeImport(
  rows: RecipeSheetRow[],
  products: PlanProduct[],
  items: PlanItem[],
) {
  const key = (s: string) => searchKey(String(s ?? ""));
  const productBy = new Map<string, PlanProduct>();
  for (const p of products) for (const n of [p.name, p.name_ar]) if (n) productBy.set(key(n), p);
  const itemBy = new Map<string, PlanItem>();
  for (const i of items) for (const n of [i.name, i.name_ar]) if (n) itemBy.set(key(n), i);

  const plans = new Map<string, RecipePlan>();
  const unknownProducts = new Set<string>();
  const unknownMaterials = new Set<string>();
  const badLines: string[] = [];
  for (const row of rows) {
    const productName = String(row.product ?? "").trim();
    const materialName = String(row.material ?? "").trim();
    if (!productName) continue;
    const product = productBy.get(key(productName));
    if (!product) {
      unknownProducts.add(productName);
      continue;
    }
    let plan = plans.get(product.id);
    if (!plan) {
      plan = {
        product_id: product.id,
        product: product.name_ar || product.name,
        price: null,
        lines: [],
      };
      plans.set(product.id, plan);
    }
    const price = Number(String(row.price ?? "").trim());
    if (
      String(row.price ?? "").trim() &&
      Number.isFinite(price) &&
      price >= 0 &&
      price !== Number(product.base_price)
    )
      plan.price = price;
    if (!materialName) continue;
    const item = itemBy.get(key(materialName));
    if (!item) {
      unknownMaterials.add(materialName);
      continue;
    }
    const word = String(row.unit ?? "")
      .trim()
      .toLowerCase();
    const unit = word ? UNIT_WORDS[word] : item.unit;
    const allowed = [
      item.unit,
      ...(bulkUnit(item.unit) !== item.unit ? [bulkUnit(item.unit)] : []),
    ];
    const qty = Number(String(row.qty ?? "").trim());
    if (!unit || !allowed.includes(unit) || !Number.isFinite(qty) || qty <= 0) {
      badLines.push(`${productName}: ${materialName} ${row.qty ?? ""} ${row.unit ?? ""}`.trim());
      continue;
    }
    const stockQty =
      Math.round((unit === item.unit ? qty : qty * bulkFactor(item.unit)) * 1e6) / 1e6;
    const same = plan.lines.find((l) => l.item_id === item.id);
    if (same) same.quantity = Math.round((same.quantity + stockQty) * 1e6) / 1e6;
    else
      plan.lines.push({
        item_id: item.id,
        material: item.name_ar || item.name,
        quantity: stockQty,
        unit,
      });
  }
  return {
    plans: [...plans.values()].filter((p) => p.lines.length > 0 || p.price !== null),
    unknownProducts: [...unknownProducts],
    unknownMaterials: [...unknownMaterials],
    badLines,
  };
}

/** Reads a recipe sheet (the one "Export recipes" makes, filled in). Columns are found by header text. */
export async function readRecipesSheet(file: File): Promise<RecipeSheetRow[]> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const cols: { product?: number; price?: number; material?: number; qty?: number; unit?: number } =
    {};
  ws.getRow(1).eachCell((cell, col) => {
    const h = cellText(cell.value).trim();
    if (h === "الصنف") cols.product = col;
    else if (h === "سعر البيع") cols.price = col;
    else if (h === "الخامة") cols.material = col;
    else if (h === "الكمية") cols.qty = col;
    else if (h === "الوحدة") cols.unit = col;
  });
  const { product, price, material, qty, unit } = cols;
  if (!product || !material || !qty)
    throw new Error('الشيت مش بنفس شكل شيت الوصفات. نزّله من زرار "شيت الوصفات" واملاه.');
  const rows: RecipeSheetRow[] = [];
  let lastProduct = "";
  ws.eachRow((row, n) => {
    if (n === 1) return;
    // A blank product cell continues the product above, so one name can head several material rows.
    const name = cellText(row.getCell(product).value).trim() || lastProduct;
    lastProduct = name;
    rows.push({
      product: name,
      price: price ? cellText(row.getCell(price).value) : "",
      material: cellText(row.getCell(material).value),
      qty: cellText(row.getCell(qty).value),
      unit: unit ? cellText(row.getCell(unit).value) : "",
    });
  });
  return rows;
}
