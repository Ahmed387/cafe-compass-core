/** Cashier floor view: tables, what each one ordered, and the cast that sits at them. */

export const DEFAULT_TABLE_COUNT = 20;
export const FLOOR_SETTINGS_KEY = "floor_tables";

/** One cart line as the cashier holds it, kept on the table until the bill. */
export type SessionLine = {
  key: string;
  product_id: string;
  product_name: string;
  size_id: string | null;
  size_name: string | null;
  unit_price: number;
  is_taxable: boolean;
  quantity: number;
  modifiers: Array<{ option_id: string; name: string; price_delta: number }>;
  original_price?: number | undefined;
  offer_title?: string | null | undefined;
  offer_double?: boolean | undefined;
  offer_id?: string | null | undefined;
  bundle_key?: string | null | undefined;
  custom?: boolean | undefined;
  /** Marked on the orders page when the round reached the table. */
  served?: boolean | undefined;
};

export type TableSession = {
  id: string;
  table_label: string;
  status: "open" | "closed" | "cancelled";
  guests: number;
  lines: SessionLine[];
  rounds: number;
  opened_at: string;
  closed_at: string | null;
  order_id: string | null;
  /** Last change to the table: a new round sent to the kitchen moves it. */
  updated_at?: string | null | undefined;
};

/** How the owner names the tables: 1, 2, 3… / A, B, C… / each table by its own name in their order. */
export type FloorMode = "numbers" | "letters" | "custom";
export type FloorConfig = { count: number; mode: FloorMode; names: string[] };

/** The saved setting, cleaned: unknown values fall back to 20 tables named A to T. */
export function floorConfig(value: unknown): FloorConfig {
  const v = (value ?? {}) as Partial<FloorConfig>;
  // Letters (A, B, C…) until the owner picks something else.
  const mode: FloorMode = v.mode === "numbers" || v.mode === "custom" ? v.mode : "letters";
  const names = Array.isArray(v.names)
    ? v.names.map((n) => String(n).trim().slice(0, 20)).filter(Boolean)
    : [];
  const count = Math.min(200, Math.max(1, Math.floor(Number(v.count) || DEFAULT_TABLE_COUNT)));
  if (mode === "custom")
    return { count: names.length || 1, mode, names: names.length ? names : ["1"] };
  return { count, mode, names: [] };
}

/** A, B, … Z, AA, AB, … for the n-th table (from 1). */
export function letterLabel(n: number): string {
  let out = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    x = Math.floor((x - 1) / 26);
  }
  return out;
}

/** The owner's tables in their order, before any busy-day extras. */
export function baseLabels(cfg: FloorConfig): string[] {
  if (cfg.mode === "custom") return [...new Set(cfg.names)];
  return Array.from({ length: cfg.count }, (_, i) =>
    cfg.mode === "letters" ? letterLabel(i + 1) : String(i + 1),
  );
}

/** Labels shown on the floor: the owner's tables, then every busy-day table that is still occupied. */
export function floorLabels(
  cfg: FloorConfig | number,
  open: Array<Pick<TableSession, "table_label">>,
): string[] {
  const base = baseLabels(
    typeof cfg === "number" ? { count: cfg, mode: "numbers", names: [] } : cfg,
  );
  const seen = new Set(base);
  const extra = open.map((s) => s.table_label).filter((label) => !seen.has(label));
  return [...base, ...Array.from(new Set(extra))];
}

/** The name of a table added mid-shift: next number, next letter, or "إضافي N" for named tables. */
export function nextExtraLabel(cfg: FloorConfig | string[], labels?: string[]): string {
  const config: FloorConfig = Array.isArray(cfg)
    ? { count: cfg.length, mode: "numbers", names: [] }
    : cfg;
  const shown = Array.isArray(cfg) ? cfg : (labels ?? baseLabels(config));
  const taken = new Set(shown);
  if (config.mode === "numbers") {
    const top = shown.reduce((m, l) => Math.max(m, Number(l) || 0), 0);
    return String(top + 1);
  }
  let n = 1;
  const make = (i: number) =>
    config.mode === "letters" ? letterLabel(config.count + i) : `إضافي ${i}`;
  while (taken.has(make(n))) n += 1;
  return make(n);
}

/** Running total of a table, the same sum the cashier screen shows before discounts and tax. */
export function sessionTotal(lines: SessionLine[]): number {
  return lines.reduce(
    (sum, l) =>
      sum + l.quantity * (l.unit_price + l.modifiers.reduce((s, m) => s + m.price_delta, 0)),
    0,
  );
}

export function sessionItemCount(lines: SessionLine[]): number {
  return lines.reduce((n, l) => n + l.quantity, 0);
}

/** Adds a new round to what the table already ordered; each line keeps a unique key. */
export function appendRound(
  existing: SessionLine[],
  round: SessionLine[],
  roundNo: number,
): SessionLine[] {
  return [...existing, ...round.map((l) => ({ ...l, key: `${l.key}-r${roundNo}` }))];
}

/** Minutes a table has been sitting, for the "since" badge. */
export function minutesSince(iso: string, now: number = Date.now()): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}

/** Which guests sit at a table: a stable pick from the cast, so a table keeps the same faces. */
export function castFor(sessionId: string, guests: number, castSize: number): number[] {
  let h = 0;
  for (const ch of sessionId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const n = Math.min(Math.max(guests, 1), 4);
  return Array.from({ length: n }, (_, i) => (h + i * 7) % castSize);
}

/**
 * Where a table is in its visit, for the hall's animations:
 * ordering (seated, nothing sent yet) → preparing (a round waits at the bar) → served (the bar
 * marked every round "تم التسليم" on the orders page).
 */
export type TableStage = "ordering" | "preparing" | "served";

export function tableStage(s: Pick<TableSession, "rounds" | "lines">): TableStage {
  const lines = s.lines ?? [];
  if (!s.rounds || lines.length === 0) return "ordering";
  return lines.some((l) => !l.served) ? "preparing" : "served";
}

/** The round a line came in with (its key ends in -rN). */
export function lineRound(line: Pick<SessionLine, "key">): number {
  const m = /-r(\d+)$/.exec(line.key);
  return m ? Number(m[1]) : 1;
}

/** Rounds still waiting at the bar, oldest first, each with its lines. */
export function pendingRounds(
  lines: SessionLine[],
): Array<{ round: number; lines: SessionLine[] }> {
  const byRound = new Map<number, SessionLine[]>();
  for (const l of lines) {
    if (l.served) continue;
    const r = lineRound(l);
    byRound.set(r, [...(byRound.get(r) ?? []), l]);
  }
  return [...byRound.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([round, ls]) => ({ round, lines: ls }));
}

/** Marks one round as delivered to the table. */
export function markRoundServed(lines: SessionLine[], round: number): SessionLine[] {
  return lines.map((l) => (lineRound(l) === round ? { ...l, served: true } : l));
}

/**
 * Apply the cashier's edits (quantities changed, lines removed) to the table's latest lines.
 * Lines the bar or another cashier added meanwhile are kept, and so are their served marks.
 */
export function applyLineEdits(
  fresh: SessionLine[],
  before: SessionLine[],
  edited: SessionLine[],
): SessionLine[] {
  const was = new Set(before.map((l) => l.key));
  const now = new Map(edited.map((l) => [l.key, l.quantity]));
  return fresh.flatMap((l) => {
    if (!was.has(l.key)) return [l];
    const qty = now.get(l.key) ?? 0;
    return qty > 0 ? [{ ...l, quantity: qty }] : [];
  });
}
