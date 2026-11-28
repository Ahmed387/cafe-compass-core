import assert from "node:assert/strict";
import { test } from "node:test";

import { auditLabels } from "../../src/lib/audit-labels.ts";

const noKeys = (key: string) => key;

test("Arabic audit rows never fall back to English words", () => {
  const ar = auditLabels(noKeys, "ar");
  assert.equal(ar.action("pos.stock_override"), "تجاوز المخزون في الكاشير");
  assert.equal(ar.action("category.archive"), "أرشفة قسم");
  assert.equal(ar.module("payroll"), "المرتبات");
  assert.equal(ar.entity("stock_overrides", null), "تجاوز المخزون");
});

test("English keeps the readable fallback", () => {
  assert.equal(auditLabels(noKeys, "en").action("pos.stock_override"), "Pos Stock Override");
});

test("a translation key always wins", () => {
  const t = (key: string) => (key === "audit.act.order.create" ? "طلب جديد" : key);
  assert.equal(auditLabels(t, "ar").action("order.create"), "طلب جديد");
});

import { cashDescription } from "../../src/lib/cash-labels.ts";

test("server-written treasury descriptions read in Arabic", () => {
  assert.equal(cashDescription("Shift cash drop", "ar"), "توريد كاش الوردية");
  assert.equal(cashDescription("Shift electronic takings (instapay)", "ar"), "تحصيل إلكتروني للوردية (instapay)");
  assert.equal(cashDescription("Electronic settlement وردية 20-9-2026", "ar"), "تسوية دفع إلكتروني وردية 20-9-2026");
  assert.equal(cashDescription("إيجار شهر نوفمبر", "ar"), "إيجار شهر نوفمبر");
  assert.equal(cashDescription("Shift cash drop", "en"), "Shift cash drop");
});
