import { normalizeName } from "./menu-names";

export type SearchableItem = {
  id: string;
  name: string | null;
  name_ar?: string | null;
  unit?: string | null;
};

/** Lower-case, Arabic letter variants folded (أ/إ/آ → ا, ى → ي, ة → ه), so "قهوه" finds "قهوة". */
export function searchKey(text: string): string {
  return normalizeName(text).toLowerCase();
}

/** Every word typed must appear in the item's English or Arabic name or unit. */
export function itemMatches(item: SearchableItem, query: string): boolean {
  const words = searchKey(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const hay = searchKey(`${item.name ?? ""} ${item.name_ar ?? ""} ${item.unit ?? ""}`);
  return words.every((w) => hay.includes(w));
}
