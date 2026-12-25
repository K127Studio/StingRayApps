import test from "node:test";
import assert from "node:assert/strict";
import { runApp } from "../../testing/index.js";

const shoes = {
  name: "products",
  i18n: { enabled: true, locales: ["en", "it"], defaultLocale: "en" },
  fields: [
    { name: "title", type: "string", translatable: true },
    { name: "color", type: "string" },
    { name: "price", type: "integer" },
    { name: "notes", type: "richtext" },
    { name: "description", type: "text", translatable: true },
  ],
};
const articles = {
  name: "articles",
  drafts: true,
  fields: [{ name: "headline", type: "string", validation: { maxLength: 80 } }, { name: "body", type: "richtext" }, { name: "slug", type: "string" }, { name: "cost", type: "integer" }],
  relations: [{ name: "product", type: "belongsTo", foreignKey: "product_id" }],
};
const settings = { apiKey: "test-key" };
const record = { id: 7, title: "Runner", color: "red", price: 90, description: null, created_at: "2026-01-01" };

/** A Gemini that answers with the language it was asked for. */
const calls = [];
function respond(url, { headers, body }) {
  assert.equal(headers["x-goog-api-key"], "test-key");
  const { systemInstruction, contents, generationConfig } = JSON.parse(body);
  const prompt = systemInstruction.parts[0].text;
  calls.push({ url, prompt, input: JSON.parse(contents[0].parts[0].text), generationConfig });
  const language = /in this language: (.+)\./.exec(prompt)?.[1] ?? "same";
  const answer = { text: `About it (${language})\n\nBuy it`, title: "Così Red & Fast" };
  return { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(Object.fromEntries(generationConfig.responseSchema.required.map((k) => [k, answer[k]]))) }] } }] };
}
const run = (input) => ((calls.length = 0), runApp("ai-text", { event: "afterCreate", model: shoes, record, settings, respond, ...input }));

test("fills a field, in every language picked, from all the values of the record", async () => {
  const { actions } = await run({ options: { field: "description", locales: ["it"], query: "Describe {{title}} in {{color}} {{nope}}", tone: "custom", customTone: "like a poet", words: 50 } });
  assert.deepEqual(actions, [{ type: "update", data: { description: "About it (en)\n\nBuy it", _translations: { it: { description: "About it (it)\n\nBuy it" } } } }]);
  assert.deepEqual(calls[0].input, { request: "Describe Runner in red {{nope}}", record: { title: "Runner", color: "red", price: 90 } });
  assert.match(calls[0].prompt, /like a poet[\s\S]*about 50 words/);
});

test("temperature: a number for the models that have it, words for all", async () => {
  await run({ options: { field: "description", temperature: 0 } });
  assert.equal(calls[0].generationConfig.temperature, undefined);
  assert.match(calls[0].prompt, /plain and predictable/);
  await run({ settings: { ...settings, model: "gemini-3.1-flash-lite" }, options: { field: "description", temperature: 2 } });
  assert.equal(calls[0].generationConfig.temperature, 2);
  assert.match(calls[0].prompt, /very creative/);
});

test("a text written by a person stays; written again only when asked and when something changed", async () => {
  const written = { ...record, description: "Mine" };
  const options = { field: "description", overwrite: true };
  assert.deepEqual([(await run({ record: written, options })).actions, calls.length], [[], 0]);
  const update = { event: "afterUpdate", previous: { ...written, price: 80 }, record: written };
  assert.equal((await run({ ...update, options: { field: "description" } })).actions.length, 0);
  assert.equal((await run({ ...update, options })).actions.length, 1);
  assert.equal((await run({ ...update, previous: { ...written, description: "Old", price: 80 }, options })).actions.length, 0, "edited by hand in this change");
  assert.equal((await run({ ...update, previous: { ...written, description: "Old" }, options })).actions.length, 0, "nothing Gemini sees has changed");
  assert.equal((await run({ event: "afterPublish", previous: written, record: written, options })).actions.length, 0, "published again as it was");
});

test("writes an article in another model, once for each record", async () => {
  const options = { destination: "record", targetModel: "articles", targetText: "body", targetTitle: "headline", targetLink: "product_id", targetValues: { slug: "{{generated.slug}}", cost: "{{price}}" }, publish: true };
  const { actions, writes } = await run({ models: [articles], options });
  assert.deepEqual(writes, [{ type: "create", model: "articles", data: { slug: "cosi-red-fast", cost: 90, headline: "Così Red & Fast", body: "About it (en)\nBuy it", product_id: 7 } }]);
  assert.equal(actions[0].type, "publish");
  assert.match(calls[0].prompt, /title must be at most 80/);
  const again = { models: [articles], records: { articles: [{ id: 3, product_id: 7 }] } };
  assert.deepEqual([(await run({ ...again, options })).writes, calls.length], [[], 0]);
  const changed = await run({ ...again, event: "afterUpdate", previous: { ...record, price: 1 }, options: { ...options, overwrite: true } });
  assert.deepEqual([changed.actions[0].type, changed.actions[0].id], ["update", 3]);
});

test("answers the API without saving", async () => {
  const input = { event: "beforeCreate", record: null, data: { title: "Runner" } };
  assert.deepEqual((await run({ ...input, options: { destination: "response", name: "pitch" } })).actions, [{ type: "respond", data: { pitch: "About it (en)\n\nBuy it" } }]);
  assert.deepEqual(Object.keys((await run({ ...input, options: { destination: "response", locales: ["it"] } })).actions[0].data.text), ["en", "it"]);
  await assert.rejects(run({ options: { destination: "response" } }), (e) => e.retry === false);
  await assert.rejects(run({ ...input, models: [articles], options: { destination: "record", targetModel: "articles" } }), (e) => e.retry === false);
});

test("a wrong key is final, a busy Gemini is not", async () => {
  const busy = (status) => run({ options: { field: "description" }, respond: () => new Response("{}", { status }) });
  await assert.rejects(busy(400), (e) => e.retry === false);
  await assert.rejects(busy(503), (e) => e.retry === undefined);
});
