import test from "node:test";
import assert from "node:assert/strict";
import { runApp } from "../../testing/index.js";

const model = {
  name: "pages",
  drafts: true,
  i18n: { enabled: true, locales: ["en", "it", "fr"], defaultLocale: "en" },
  fields: [
    { name: "title", type: "string", translatable: true },
    { name: "body", type: "richtext", translatable: true },
    { name: "code", type: "string" },
  ],
};
const settings = { apiKey: "test-key" };

/** A Gemini that answers "[it] text". */
function respond(url, { body, headers }) {
  assert.equal(headers["x-goog-api-key"], "test-key");
  const request = JSON.parse(body);
  const to = request.systemInstruction.parts[0].text.match(/to the language "(\w+)"/)[1];
  const { segments } = JSON.parse(request.contents[0].parts[0].text);
  return { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ segments: segments.map((s) => ({ i: s.i, text: `[${to}] ${s.text}` })) }) }] } }] };
}

test("translates every translatable field into every language, keeping rich text marks", async () => {
  const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Dive " }, { type: "text", text: "deep", marks: [{ type: "bold" }] }] }] };
  const { actions } = await runApp("auto-translate", { event: "afterCreate", model, record: { id: 1, title: "Hello", body, code: "X" }, translations: { fr: { title: "Bonjour" } }, settings, respond });
  const { it, fr } = actions[0].data._translations;
  assert.equal(actions[0].type, "update");
  assert.equal(it.title, "[it] Hello");
  assert.deepEqual(it.body.content[0].content, [{ type: "text", text: "[it] Dive " }, { type: "text", text: "[it] deep", marks: [{ type: "bold" }] }]);
  assert.equal(it.code, undefined);
  assert.equal(fr.title, undefined, "a translation that is there already stays");
});

test("after an update translates only what changed, again", async () => {
  const translations = { it: { title: "Ciao" }, fr: { title: "Bonjour" } };
  const { actions } = await runApp("auto-translate", { event: "afterUpdate", model, record: { id: 1, title: "New" }, previous: { id: 1, title: "Old" }, translations, options: { locales: ["it"] }, settings, respond });
  assert.deepEqual(actions, [{ type: "update", data: { _translations: { it: { title: "[it] New" } } } }]);
  const same = await runApp("auto-translate", { event: "afterUpdate", model, record: { id: 1, title: "Same", code: "b" }, previous: { id: 1, title: "Same", code: "a" }, translations, settings, respond });
  assert.deepEqual([same.actions, same.requests.length], [[], 0]);
});

test("before saving, translations go in with the record and typed ones are kept", async () => {
  const { actions } = await runApp("auto-translate", { event: "beforeCreate", model, data: { title: "Hi", _translations: { fr: { title: "Salut" } } }, settings, respond });
  assert.deepEqual(actions, [{ type: "set", data: { _translations: { it: { title: "[it] Hi" } } } }]);
});

test("a wrong key is final, a busy Gemini is worth another try", async () => {
  const run = (status) => runApp("auto-translate", { event: "afterCreate", model, record: { id: 1, title: "Hi" }, settings, respond: () => new Response(JSON.stringify({ error: { message: "no" } }), { status }) });
  await assert.rejects(run(400), (e) => e.retry === false);
  await assert.rejects(run(503), (e) => e.retry === undefined);
});
