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
  qty: number;
  unit: string;
  cost: number;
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
