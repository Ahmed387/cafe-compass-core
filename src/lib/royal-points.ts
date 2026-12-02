/** Royal points: every N points = one free drink. Off until the owner turns it on. */
export const ROYAL_POINTS_KEY = "visit_rewards";

export type RoyalMode = "item" | "visit";
export type RoyalConfig = {
  enabled: boolean;
  perReward: number;
  mode: RoyalMode;
  dailyCap: number;
};

/** The saved setting, cleaned, with the same defaults the database uses. */
export function royalConfig(value: unknown): RoyalConfig {
  const v = (value ?? {}) as Record<string, unknown>;
  const per = Math.floor(Number(v["visits_per_reward"]));
  const cap = Math.floor(Number(v["daily_cap"]));
  return {
    enabled: v["enabled"] === true,
    perReward: Number.isFinite(per) && per >= 2 && per <= 100 ? per : 10,
    mode: v["mode"] === "visit" ? "visit" : "item",
    dailyCap: Number.isFinite(cap) && cap > 0 && cap <= 50 ? cap : 0,
  };
}

/** One line for the cashier: how close the customer is to a free drink. */
export function royalProgress(
  points: number,
  perReward: number,
): { ready: boolean; left: number; shown: number } {
  const p = Math.max(0, Math.floor(points));
  return { ready: p >= perReward, left: Math.max(perReward - p, 0), shown: Math.min(p, perReward) };
}
