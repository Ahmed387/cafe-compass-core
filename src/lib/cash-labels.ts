/**
 * Treasury rows written by the server carry English descriptions ("Shift cash drop").
 * Show them in Arabic; anything typed by a person is left exactly as written.
 */
const RULES: [RegExp, string][] = [
  [/^Shift cash drop$/i, "توريد كاش الوردية"],
  [/^Drawer float top-up$/i, "تكملة عهدة الدرج"],
  [/^Shift cash deposit \(stuck shift closure\)$/i, "توريد كاش (تقفيل وردية معلّقة)"],
  [/^Shift electronic takings \((.+)\)$/i, "تحصيل إلكتروني للوردية ($1)"],
  [/^Electronic settlement 0$/i, "تسوية دفع إلكتروني"],
  [/^Electronic settlement (.+)$/i, "تسوية دفع إلكتروني $1"],
  [/^Expense$/i, "مصروف"],
  [/^Shift cash drop correction$/i, "تصحيح توريد كاش الوردية"],
  [/^Drawer float returned$/i, "رجوع عهدة الدرج"],
  [/^Supplier payment$/i, "دفع لمورد"],
  [/^Salary payment$/i, "صرف مرتب"],
  [/^Partner withdrawal$/i, "سحب شريك"],
  [/^Approved withdrawal$/i, "سحب شريك (موافق عليه)"],
  [/^Partner dividend payout \(cash\)$/i, "صرف أرباح شريك (كاش)"],
  [/^Partner dividend payout \(bank \/ InstaPay\)$/i, "صرف أرباح شريك (بنك / إنستاباي)"],
  [/^Final partnership settlement \((.+)\)$/i, "تصفية شراكة نهائية ($1)"],
];

export function cashDescription(text: string | null | undefined, lang: "ar" | "en"): string {
  const value = (text ?? "").trim();
  if (!value || lang !== "ar") return value;
  for (const [re, ar] of RULES) if (re.test(value)) return value.replace(re, ar);
  return value;
}
