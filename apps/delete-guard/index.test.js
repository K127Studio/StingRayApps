import test from "node:test";
import assert from "node:assert/strict";
import { runApp } from "../../testing/index.js";

const model = { name: "orders", fields: [{ name: "status", type: "string" }, { name: "locked", type: "boolean" }] };
const remove = (record, options) => runApp("delete-guard", { event: "beforeDelete", model, record, options });

test("refuses protected records only", async () => {
  const options = { field: "status", values: "Paid\nshipped" };
  assert.deepEqual((await remove({ id: 1, status: "paid" }, options)).actions, [{ type: "reject", message: "This record is protected and cannot be deleted" }]);
  assert.deepEqual((await remove({ id: 1, status: "draft" }, options)).actions, []);
});

test("yes/no fields", async () => {
  const options = { field: "locked", values: "true", message: "Locked" };
  assert.equal((await remove({ id: 1, locked: 1 }, options)).actions[0].message, "Locked");
  assert.deepEqual((await remove({ id: 1, locked: 0 }, options)).actions, []);
});
