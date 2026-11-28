import { test } from "node:test";
import assert from "node:assert/strict";

import { targetChangeBlocker } from "../../src/lib/user-admin-rules.ts";

const base = { actorIsRoot: false, actorIsSuper: false, targetIsRoot: false, targetIsSuper: false };

test("only the owner can change the owner account", () => {
  assert.match(
    String(
      targetChangeBlocker({ ...base, actorIsSuper: true, targetIsRoot: true, targetIsSuper: true }),
    ),
    /owner/,
  );
  assert.equal(
    targetChangeBlocker({
      ...base,
      actorIsRoot: true,
      actorIsSuper: true,
      targetIsRoot: true,
      targetIsSuper: true,
    }),
    null,
  );
});

test("only a Super Admin can change another Super Admin", () => {
  assert.match(String(targetChangeBlocker({ ...base, targetIsSuper: true })), /Super Admin/);
  assert.equal(targetChangeBlocker({ ...base, actorIsSuper: true, targetIsSuper: true }), null);
});

test("ordinary staff can be changed by anyone holding the permission", () => {
  assert.equal(targetChangeBlocker(base), null);
});
