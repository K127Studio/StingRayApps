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
const run = (input) => runApp("auto-translate", { event: "afterCreate", model, ...input });

test("translates every translatable field into every language, keeping rich text marks", async () => {
  const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Dive " }, { type: "text", text: "deep", marks: [{ type: "bold" }] }] }] };
  const { actions } = await run({ record: { id: 1, title: "Hello", body, code: "X" }, translations: { fr: { title: "Bonjour" } } });
  const { it, fr } = actions[0].data._translations;
  assert.equal(actions[0].type, "update");
  assert.equal(it.title, "[it] Hello");
  assert.deepEqual(it.body.content[0].content, [{ type: "text", text: "[it] Dive " }, { type: "text", text: "[it] deep", marks: [{ type: "bold" }] }]);
  assert.equal(it.code, undefined);
  assert.equal(fr.title, undefined, "a translation that is there already stays");
});

test("its own translations follow the original, those of a person do not", async () => {
  const first = await run({ record: { id: 1, title: "Old" } });
  const translations = first.actions[0].data._translations;
  const update = { event: "afterUpdate", previous: { id: 1, title: "Old" }, record: { id: 1, title: "New" }, notes: first.notes };
  assert.deepEqual((await run({ ...update, translations })).actions[0].data._translations, { it: { title: "[it] New" }, fr: { title: "[fr] New" } });
  const corrected = { ...translations, it: { title: "Corretto" } };
  assert.deepEqual((await run({ ...update, notes: first.notes, translations: corrected })).actions[0].data._translations.it, undefined);
  const again = await run({ ...update, translations: corrected, options: { overwrite: true, locales: ["it"] } });
  assert.deepEqual(again.actions[0].data._translations, { it: { title: "[it] New" } }, "unless the connection says so");
  const same = await run({ event: "afterUpdate", previous: { id: 1, title: "Old", code: "a" }, record: { id: 1, title: "Old", code: "b" }, translations: corrected, options: { overwrite: true } });
  assert.deepEqual([same.actions, same.asked.length], [[], 0], "nor when something else changed");
});

test("a translation emptied on purpose stays empty", async () => {
  assert.deepEqual((await run({ event: "manual", record: { id: 1, title: "Hi" }, translations: { it: { title: "" }, fr: { title: "" } } })).actions, []);
});

const beers = {
  name: "beers",
  i18n: { enabled: true, locales: ["en", "it", "kh"], defaultLocale: "en" },
  fields: [
    { name: "name", type: "string", perLanguage: true },
    { name: "specs", type: "text", perLanguage: true },
    { name: "content", type: "json", perLanguage: true },
  ],
};
const record = {
  id: 5,
  name: "Lager",
  specs: JSON.stringify({ en: [{ label: "Hops", value: "Citra", amount: 3 }, { label: "ABV", value: "5%" }], it: [{ label: "Luppoli", value: "", amount: 3 }] }),
  content: [{ type: "hero", props: { title: { en: "Taste it", it: "Provala" }, image: "/media/1/a.png" } }, { type: "list", props: { items: { en: ["One", "Two"] } } }],
};

test("columns with every language inside: fills only what is missing, at any depth", async () => {
  const { actions, asked } = await run({ model: beers, record, options: { locales: ["it"] } });
  const { name, specs, content } = actions[0].data;
  assert.deepEqual(JSON.parse(name), { en: "Lager", it: "[it] Lager" }, "plain text is text of the main language");
  assert.deepEqual(JSON.parse(specs).it, [{ label: "Luppoli", value: "[it] Citra", amount: 3 }, { label: "[it] ABV", value: "5%" }]);
  assert.deepEqual(content, [{ type: "hero", props: { title: { en: "Taste it", it: "Provala" }, image: "/media/1/a.png" } }, { type: "list", props: { items: { en: ["One", "Two"], it: ["[it] One", "[it] Two"] } } }]);
  assert.deepEqual(Object.values(asked[0].texts), ["Lager", "Citra", "ABV", "One", "Two"]);
});

test("a list rewritten by a person stays; its own follows the original", async () => {
  const listed = (value) => ({ id: 5, name: null, specs: null, content: [{ items: value }] });
  const mine = await run({ model: beers, record: listed({ en: ["One", "Two"] }), options: { locales: ["it"] } });
  const done = mine.actions[0].data.content[0].items;
  const next = await run({ model: beers, event: "afterUpdate", record: listed({ ...done, en: ["One"] }), notes: mine.notes, options: { locales: ["it"] } });
  assert.deepEqual(next.actions[0].data.content[0].items.it, ["[it] One"], "a line removed from the original goes away");
  assert.equal(next.asked.length, 0);
  assert.deepEqual((await run({ model: beers, record: listed({ en: ["One", "Two", "Three"], it: ["Uno e due"] }), options: { locales: ["it"] } })).actions, []);
});

test("an extension chooses languages, asks how much is missing, and hears what was done", async () => {
  const ask = (input) => run({ model: beers, event: "manual", record, settings: { codes: { kh: "km" }, keep: "Kampot\nFlowers, Sons", about: "A brewery" }, input });
  const check = await ask({ locales: ["it"], check: true });
  assert.deepEqual([check.actions, check.asked.length], [[{ type: "respond", data: { missing: 5, locales: { it: 5 } } }], 0]);
  const done = await ask({ locales: ["kh"] });
  assert.deepEqual([done.asked[0].from, done.asked[0].to, done.asked[0].keep, done.asked[0].about], ["en", "km", ["Kampot", "Flowers", "Sons"], "A brewery"]);
  assert.deepEqual(done.actions[1], { type: "respond", data: { translated: 7, provider: "test", model: "test" } });
  const back = await run({ model: beers, event: "manual", record: { id: 5, name: '{"it":"Birra"}', specs: null, content: null }, input: { from: "it", locales: ["en"] } });
  assert.deepEqual(JSON.parse(back.actions[0].data.name), { it: "Birra", en: "[en] Birra" });
  assert.deepEqual((await run({ event: "manual", record: { id: 1, title: null }, translations: { it: { title: "Ciao" } }, input: { from: "it", locales: ["en"] } })).actions[0].data, { title: "[en] Ciao" });
});

test("a record saved again while the AI was working is not written over", async () => {
  const records = { beers: [structuredClone(record)] };
  const ai = { translate: ({ texts }) => ((records.beers[0].name = "Pilsner"), { texts }) };
  const saved = await run({ model: beers, record, records, ai });
  assert.deepEqual([saved.actions, saved.notes], [[], {}]);
  records.beers[0].name = "Lager";
  await assert.rejects(run({ model: beers, event: "manual", record, records, ai }), /changed while/);
});
