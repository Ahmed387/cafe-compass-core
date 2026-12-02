import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  appendRound,
  baseLabels,
  floorConfig,
  tableStage,
  floorLabels,
  letterLabel,
  nextExtraLabel,
  sessionTotal,
} from "../../src/lib/floor.ts";

describe("floor tables", () => {
  it("defaults to 20 tables named A to T", () => {
    const labels = baseLabels(floorConfig(undefined));
    assert.equal(labels.length, 20);
    assert.equal(labels[0], "A");
    assert.equal(labels[19], "T");
    assert.deepEqual(baseLabels(floorConfig({ count: 3, mode: "numbers" })), ["1", "2", "3"]);
  });
  it("names tables by letters", () => {
    assert.equal(letterLabel(1), "A");
    assert.equal(letterLabel(27), "AA");
    assert.deepEqual(baseLabels(floorConfig({ count: 3, mode: "letters" })), ["A", "B", "C"]);
  });
  it("keeps custom names in the owner's order", () => {
    const cfg = floorConfig({ mode: "custom", names: ["VIP", " جنينة 1 ", "", "الشباك"] });
    assert.deepEqual(baseLabels(cfg), ["VIP", "جنينة 1", "الشباك"]);
  });
  it("names the busy-day table after the scheme", () => {
    assert.equal(
      nextExtraLabel(floorConfig({ count: 5, mode: "numbers" }), ["1", "2", "3", "4", "5"]),
      "6",
    );
    assert.equal(
      nextExtraLabel(floorConfig({ count: 3, mode: "letters" }), ["A", "B", "C", "D"]),
      "E",
    );
    assert.equal(
      nextExtraLabel(floorConfig({ mode: "custom", names: ["VIP"] }), ["VIP"]),
      "إضافي 1",
    );
  });
  it("shows open extra tables after the base ones", () => {
    assert.deepEqual(
      floorLabels(floorConfig({ count: 2, mode: "numbers" }), [
        { table_label: "3" },
        { table_label: "1" },
      ]),
      ["1", "2", "3"],
    );
  });
  it("sums rounds and keeps keys unique", () => {
    const line = {
      key: "a",
      product_id: "p",
      product_name: "Latte",
      size_id: null,
      size_name: null,
      unit_price: 50,
      is_taxable: false,
      quantity: 2,
      modifiers: [{ option_id: "o", name: "shot", price_delta: 10 }],
    };
    const all = appendRound([line], [line], 2);
    assert.deepEqual(
      all.map((l) => l.key),
      ["a", "a-r2"],
    );
    assert.equal(sessionTotal(all), 240);
  });
});

describe("table stage for the hall", () => {
  const t0 = Date.parse("2026-12-02T12:00:00Z");
  it("is ordering until a round is sent, preparing for 5 minutes, then served", () => {
    const opened = new Date(t0).toISOString();
    assert.equal(tableStage({ rounds: 0, opened_at: opened }, t0 + 60000), "ordering");
    const sent = new Date(t0 + 60000).toISOString();
    assert.equal(
      tableStage({ rounds: 1, opened_at: opened, updated_at: sent }, t0 + 3 * 60000),
      "preparing",
    );
    assert.equal(
      tableStage({ rounds: 1, opened_at: opened, updated_at: sent }, t0 + 7 * 60000),
      "served",
    );
  });
});
