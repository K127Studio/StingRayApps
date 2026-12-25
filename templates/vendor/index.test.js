import test from "node:test";
import assert from "node:assert/strict";
import { connectApp, runApp } from "../../testing/index.js";

test("exchanges the code for a token", async () => {
  const { saved, requests } = await connectApp("{{id}}", { params: { code: "abc" }, respond: () => ({ access_token: "secret", account: "Ada" }) });
  assert.deepEqual(saved, { token: "secret", account: "Ada" });
  assert.equal(JSON.parse(requests[0].body).code, "abc");
});

test("writes the summary in the field the admin picked", async () => {
  const { actions } = await runApp("{{id}}", {
    event: "beforeCreate",
    model: { name: "posts", fields: [{ name: "body", type: "text" }, { name: "intro", type: "string" }] },
    data: { body: "A long text" },
    settings: { token: "secret" },
    options: { from: "body", to: "intro" },
    respond: () => ({ summary: "Short" }),
  });
  assert.deepEqual(actions, [{ type: "set", data: { intro: "Short" } }]);
});
