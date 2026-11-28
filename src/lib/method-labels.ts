const METHODS: Record<string, { ar: string; en: string }> = {
  cash: { ar: "كاش", en: "Cash" },
  instapay: { ar: "إنستاباي", en: "InstaPay" },
  wallet: { ar: "محفظة إلكترونية", en: "Mobile wallet" },
  visa: { ar: "فيزا", en: "Card" },
  card: { ar: "فيزا", en: "Card" },
  bank: { ar: "تحويل بنكي", en: "Bank transfer" },
  credit: { ar: "آجل", en: "On credit" },
  cashback: { ar: "رصيد كاش باك", en: "Cashback wallet" },
};

/** "cash" → "كاش". A method the venue added itself shows by its own key. */
export function methodLabel(key: string | null | undefined, lang: "ar" | "en"): string {
  if (!key) return "—";
  return METHODS[key.toLowerCase()]?.[lang] ?? key;
}
