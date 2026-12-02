import assert from "node:assert/strict";
import { test } from "node:test";

import { royalConfig, royalProgress } from "../../src/lib/royal-points.ts";

test("Royal points are off with 10 drinks per free one until the owner sets them", () => {
  assert.deepEqual(royalConfig(null), { enabled: false, perReward: 10, mode: "item", dailyCap: 0 });
  assert.deepEqual(
    royalConfig({ enabled: true, visits_per_reward: 6, mode: "visit", daily_cap: 3 }),
    {
      enabled: true,
      perReward: 6,
      mode: "visit",
      dailyCap: 3,
    },
  );
  assert.equal(royalConfig({ visits_per_reward: 1 }).perReward, 10);
});

test("progress line for the cashier", () => {
  assert.deepEqual(royalProgress(7, 10), { ready: false, left: 3, shown: 7 });
  assert.deepEqual(royalProgress(12, 10), { ready: true, left: 0, shown: 10 });
});
