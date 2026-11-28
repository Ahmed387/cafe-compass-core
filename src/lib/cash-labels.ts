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
];

export function cashDescription(text: string | null | undefined, lang: "ar" | "en"): string {
  const value = (text ?? "").trim();
  if (!value || lang !== "ar") return value;
  for (const [re, ar] of RULES) if (re.test(value)) return value.replace(re, ar);
  return value;
}
