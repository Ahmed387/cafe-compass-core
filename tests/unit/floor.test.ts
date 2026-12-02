import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  appendRound,
  baseLabels,
  floorConfig,
  tableStage,
  pendingRounds,
  markRoundServed,
  type SessionLine,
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
  const line = (key: string, served?: boolean) =>
    ({
      key,
      product_id: "p",
      product_name: "Latte",
      size_id: null,
      size_name: null,
      unit_price: 50,
      is_taxable: false,
      quantity: 1,
      modifiers: [],
      ...(served ? { served } : {}),
    }) as SessionLine;
  it("is ordering until a round is sent, preparing until the bar marks it delivered", () => {
    assert.equal(tableStage({ rounds: 0, lines: [] }), "ordering");
    const lines = [line("a-r1"), line("b-r1"), line("c-r2")];
    assert.equal(tableStage({ rounds: 2, lines }), "preparing");
    assert.deepEqual(
      pendingRounds(lines).map((r) => [r.round, r.lines.length]),
      [
        [1, 2],
        [2, 1],
      ],
    );
    const one = markRoundServed(lines, 1);
    assert.deepEqual(
      pendingRounds(one).map((r) => r.round),
      [2],
    );
    assert.equal(tableStage({ rounds: 2, lines: one }), "preparing");
    assert.equal(tableStage({ rounds: 2, lines: markRoundServed(one, 2) }), "served");
  });
});

it("editing a table's bill keeps lines added meanwhile and their served marks", async () => {
  const { applyLineEdits } = await import("../../src/lib/floor");
  const line = (key: string, quantity: number, served = false) =>
    ({
      key,
      product_id: key,
      product_name: key,
      size_id: null,
      size_name: null,
      unit_price: 10,
      is_taxable: false,
      quantity,
      modifiers: [],
      served,
    }) as never;
  const before = [line("a-r1", 2), line("b-r1", 1)];
  const edited = [line("a-r1", 1)]; // a: 2 → 1, b removed
  const fresh = [line("a-r1", 2, true), line("b-r1", 1), line("c-r2", 3)]; // bar served a; round 2 came in
  const out = applyLineEdits(fresh, before, edited) as Array<{
    key: string;
    quantity: number;
    served?: boolean;
  }>;
  assert.deepEqual(
    out.map((l) => [l.key, l.quantity, Boolean(l.served)]),
    [
      ["a-r1", 1, true],
      ["c-r2", 3, false],
    ],
  );
});
