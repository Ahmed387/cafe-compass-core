export const JOB_TITLES: Record<string, { ar: string; en: string }> = {
  cashier: { ar: "كاشير", en: "Cashier" },
  barista: { ar: "باريستا", en: "Barista" },
  floor_staff: { ar: "خدمة صالة", en: "Floor Staff" },
  manager: { ar: "مدير", en: "Manager" },
  general_manager: { ar: "شريك مدير / مدير تشغيلي", en: "Managing partner / GM" },
};

/** "floor_staff" → "خدمة صالة". Unknown titles (typed by hand) show as written. */
export function jobTitleLabel(code: string | null | undefined, lang: "ar" | "en"): string {
  if (!code) return "";
  return JOB_TITLES[code]?.[lang] ?? code;
}
