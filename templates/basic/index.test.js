import test from "node:test";
import assert from "node:assert/strict";
import { runApp } from "../../testing/index.js";

test("sends the title", async () => {
  const { actions } = await runApp("{{id}}", {
    event: "afterCreate",
    model: { name: "posts", fields: [{ name: "headline", type: "string" }] },
    record: { id: 1, headline: "Hello" },
    settings: { url: "https://example.com/hook" },
    options: { title: "headline" },
  });
  assert.equal(actions[0].json.title, "Hello");
});
