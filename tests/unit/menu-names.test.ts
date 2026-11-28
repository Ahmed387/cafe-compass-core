import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeName } from "../../src/lib/menu-names.ts";

test("matches names that differ only in spacing or letter forms", () => {
  assert.equal(normalizeName("  إسبريسو   دبل "), normalizeName("اسبريسو دبل"));
  assert.equal(normalizeName("قهوة تركي"), normalizeName("قهوه تركي"));
  assert.equal(normalizeName("شاي بالنعناع"), "شاي بالنعناع");
});

test("keeps different products apart", () => {
  assert.notEqual(normalizeName("لاتيه"), normalizeName("لاتيه ساخن"));
});
