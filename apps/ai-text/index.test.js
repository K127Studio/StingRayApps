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
const record = { id: 7, title: "Runner", color: "red", price: 90, description: null, created_at: "2026-01-01" };

/** An AI that answers with the language it was asked for. */
const ai = {
  generate({ instructions, keys }) {
    const language = /in this language: (.+)\./.exec(instructions)?.[1] ?? "same";
    const answer = { text: `About it (${language})\n\nBuy it`, title: "Così Red & Fast" };
    return { values: Object.fromEntries(keys.map((k) => [k, answer[k]])) };
  },
};
const run = (input) => runApp("ai-text", { event: "afterCreate", model: shoes, record, ai, ...input });

test("fills a field, in every language picked, from all the values of the record", async () => {
  const { actions, asked } = await run({ options: { field: "description", locales: ["it"], query: "Describe {{title}} in {{color}} {{nope}}", tone: "custom", customTone: "like a poet", words: 50 } });
  assert.deepEqual(actions, [{ type: "update", data: { description: "About it (en)\n\nBuy it", _translations: { it: { description: "About it (it)\n\nBuy it" } } } }]);
  assert.deepEqual(asked[0].input, { request: "Describe Runner in red {{nope}}", record: { title: "Runner", color: "red", price: 90 } });
  assert.match(asked[0].instructions, /like a poet[\s\S]*about 50 words/);
});

test("temperature: the number, and the same in words for the models that do not have it", async () => {
  const [plain, wild] = [await run({ options: { field: "description", temperature: 0 } }), await run({ options: { field: "description", temperature: 2 } })];
  assert.deepEqual([plain.asked[0].temperature, wild.asked[0].temperature], [0, 2]);
  assert.match(plain.asked[0].instructions, /plain and predictable/);
  assert.match(wild.asked[0].instructions, /very creative/);
});

test("a text written by a person stays; written again only when asked and when something changed", async () => {
  const written = { ...record, description: "Mine" };
  const options = { field: "description", overwrite: true };
  const kept = await run({ record: written, options });
  assert.deepEqual([kept.actions, kept.asked], [[], []]);
  const update = { event: "afterUpdate", previous: { ...written, price: 80 }, record: written };
  assert.equal((await run({ ...update, options: { field: "description" } })).actions.length, 0);
  assert.equal((await run({ ...update, options })).actions.length, 1);
  assert.equal((await run({ ...update, previous: { ...written, description: "Old", price: 80 }, options })).actions.length, 0, "edited by hand in this change");
  assert.equal((await run({ ...update, previous: { ...written, description: "Old" }, options })).actions.length, 0, "nothing the AI sees has changed");
  assert.equal((await run({ event: "afterPublish", previous: written, record: written, options })).actions.length, 0, "published again as it was");
});

test("writes an article in another model, once for each record", async () => {
  const options = { destination: "record", targetModel: "articles", targetText: "body", targetTitle: "headline", targetLink: "product_id", targetValues: { slug: "{{generated.slug}}", cost: "{{price}}" }, publish: true };
  const { actions, writes, asked } = await run({ models: [articles], options });
  assert.deepEqual(writes, [{ type: "create", model: "articles", data: { slug: "cosi-red-fast", cost: 90, headline: "Così Red & Fast", body: "About it (en)\nBuy it", product_id: 7 } }]);
  assert.equal(actions[0].type, "publish");
  assert.match(asked[0].instructions, /title must be at most 80/);
  const again = { models: [articles], records: { articles: [{ id: 3, product_id: 7 }] } };
  const twice = await run({ ...again, options });
  assert.deepEqual([twice.writes, twice.asked], [[], []]);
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

test("one text at a time: those already closed do not count", async () => {
  const options = { destination: "record", targetModel: "articles", targetText: "body", targetLink: "product_id", targetOpen: { state: { _neq: "sent" } } };
  const queries = [];
  const input = { models: [articles], options, records: { articles: [] }, onQuery: (model, payload) => queries.push(payload.where) };
  assert.equal((await run(input)).writes.length, 1);
  assert.deepEqual(queries, [{ _and: [{ product_id: { _eq: 7 } }, { state: { _neq: "sent" } }] }]);
});

test("columns with every language inside: the AI reads one language, and writing keeps the others", async () => {
  const beers = { name: "beers", i18n: { enabled: true, locales: ["en", "it"], defaultLocale: "en" }, fields: [{ name: "name", type: "string", perLanguage: true }, { name: "specs", type: "text", perLanguage: true }, { name: "tagline", type: "string", perLanguage: true }] };
  const beer = { id: 1, name: '{"en":"Lager","it":"Chiara"}', specs: '[{"label":{"en":"Hops","it":"Luppoli"},"value":"Citra"}]', tagline: '{"it":"Fresca"}' };
  const { actions, asked } = await run({ model: beers, record: beer, options: { field: "tagline", locales: ["it"], query: "Describe {{name}}" } });
  assert.deepEqual(asked.map((a) => a.input), [{ request: "Describe Lager", record: { name: "Lager", specs: [{ label: "Hops", value: "Citra" }] } }]);
  assert.deepEqual(actions, [{ type: "update", data: { tagline: '{"it":"Fresca","en":"About it (en) Buy it"}' } }]);
});

test("an extension gets the text back, and can add to the request", async () => {
  const { actions, asked } = await run({ event: "manual", input: { request: "Mention the discount" }, options: { destination: "response", name: "pitch" } });
  assert.deepEqual(actions, [{ type: "respond", data: { pitch: "About it (en)\n\nBuy it" } }]);
  assert.match(asked[0].input.request, /Mention the discount$/);
});
