import { createHash } from "node:crypto";

/*
 * A text to translate is found in two places: fields with a value per language (translatable), and columns that
 * hold every language as JSON, {"en": …, "it": …}, at the top or anywhere inside (perLanguage). Both become
 * "units": a value in each language, of any shape. The app walks the shape of the original and fills the others.
 *
 * It remembers what it wrote, as [hash of the original, hash of the translation] for each text. A translation that
 * no longer matches was written by a person.
 */

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("base64url").slice(0, 10);
const isBlank = (v) => v === undefined || v === null || (typeof v === "string" && !v.trim());
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const list = (text) => String(text ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
const slugify = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/** Numbers, addresses and the like are the same in every language. */
const hasWords = (s) => /\p{L}/u.test(s) && !/^\s*(https?:\/\/|\/|#|mailto:|tel:)\S*\s*$/i.test(s);

/** Calls visit(node) on every text node of a rich text document, always in the same order. */
function textNodes(node, visit) {
  if (typeof node?.text === "string" && node.text.trim()) visit(node);
  for (const child of node?.content ?? []) textNodes(child, visit);
}

/* ------------------------------------------------------------- finding the texts */

/** A perLanguage column as a tree. Text that is not JSON was written before there were languages: it is the main one. */
function openColumn(value, main) {
  let tree = value;
  if (typeof value === "string") {
    try {
      tree = JSON.parse(value);
    } catch {
      /* plain text */
    }
  }
  if (typeof tree !== "object" || tree === null) return { [main]: value };
  return Array.isArray(tree) && tree.length && tree.every((v) => typeof v === "string") ? { [main]: tree } : structuredClone(tree);
}

/** Every object inside a tree whose keys are all languages. */
function languageObjects(tree, languages, path, found = []) {
  if (isObject(tree) && Object.keys(tree).length && Object.keys(tree).every((k) => languages.includes(k))) found.push({ path, values: tree });
  else if (tree && typeof tree === "object") for (const [k, v] of Object.entries(tree)) languageObjects(v, languages, `${path}.${k}`, found);
  return found;
}

function unitsOf({ model, previous }, fields, record, stored, from) {
  const main = model.i18n.defaultLocale;
  return fields.flatMap((field) => {
    if (field.perLanguage) {
      if (isBlank(record[field.name])) return [];
      const tree = openColumn(record[field.name], main);
      const before = new Map(previous && !isBlank(previous[field.name]) ? languageObjects(openColumn(previous[field.name], main), model.i18n.locales, field.name).map((u) => [u.path, u.values]) : []);
      return languageObjects(tree, model.i18n.locales, field.name).map((u) => ({ field, tree, before: before.get(u.path)?.[from], ...u }));
    }
    return [{ field, path: field.name, values: { ...inEvery(stored, field.name), [main]: record[field.name] }, before: from === main ? previous?.[field.name] : undefined }];
  });
}
const inEvery = (stored, name) => Object.fromEntries(Object.entries(stored).map(([locale, values]) => [locale, values[name]]));

/* ------------------------------------------------------------- filling one language */

/** Fills one language: `texts` is what the AI has to translate, `finish` puts it in place. */
function plan({ notes, overwrite, hasPrevious }) {
  const texts = [];
  const written = {};
  const ask = (text) => {
    const at = texts.push(text) - 1;
    return (done) => done[at];
  };
  const isOurs = (path, v) => (isBlank(v) ? true : typeof v === "object" && !notes[path] ? Object.entries(v).every(([k, x]) => isOurs(`${path}.${k}`, x)) : notes[path]?.[1] === hash(v));

  /** A value translated in one piece. `before`: the original as it was. `make`: how to get the new one. */
  function whole(path, source, target, before, make, emptied) {
    const ours = !isBlank(target) && notes[path]?.[1] === hash(target);
    if (isBlank(source)) return () => (ours ? null : target);
    const stale = isBlank(target) ? !(emptied && target === "") : ours ? notes[path][0] !== hash(source) : overwrite && hasPrevious && hash(before ?? null) !== hash(source);
    if (!stale) {
      if (ours) written[path] = notes[path];
      return () => target;
    }
    const value = make();
    return (done) => {
      const translated = value(done);
      written[path] = [hash(source), hash(translated)];
      return translated;
    };
  }

  function fill(path, source, target, before, { native, field }) {
    const inside = (k) => fill(`${path}.${k}`, source[k], target?.[k], before?.[k], { field });
    if (Array.isArray(source)) {
      const now = Array.isArray(target) ? target : [];
      // Lines of text have no names: once a person has changed the list, which line is which is a guess.
      if (source.every((v) => typeof v === "string") && !overwrite && !isOurs(path, now)) return () => target;
      const items = source.map((_, i) => inside(i));
      const extra = now.slice(source.length).filter((v, i) => !isOurs(`${path}.${source.length + i}`, v));
      return (done) => [...items.map((item) => item(done)), ...extra];
    }
    if (isObject(source)) {
      const items = Object.keys(source).map((k) => [k, inside(k)]);
      const extra = Object.entries(isObject(target) ? target : {}).filter(([k, v]) => !(k in source) && !isOurs(`${path}.${k}`, v));
      return (done) => Object.fromEntries([...items.map(([k, item]) => [k, item(done)]), ...extra].filter(([, v]) => v !== undefined));
    }
    const make = () => {
      if (typeof source !== "string" || !hasWords(source)) return () => source;
      const translated = ask(source);
      return field.validation?.format === "slug" ? (done) => slugify(translated(done)) : translated;
    };
    return whole(path, source, target, before, make, native);
  }

  function richtext(path, source, target, before) {
    return whole(
      path,
      source,
      target,
      before,
      () => {
        const parts = [];
        textNodes(source, (n) => parts.push(hasWords(n.text) ? ask(n.text) : () => n.text));
        return (done) => {
          const copy = structuredClone(source);
          let i = 0;
          textNodes(copy, (n) => {
            // Spaces around a bold or linked word belong to the layout, not to the translation.
            const [, before, , after] = n.text.match(/^(\s*)([\s\S]*?)(\s*)$/);
            n.text = before + parts[i++](done).trim() + after;
          });
          return copy;
        };
      },
      true,
    );
  }

  return {
    texts,
    written,
    unit({ field, path, values, before }, from, to) {
      const source = values[from];
      if (field.type === "richtext" && isObject(source)) return richtext(path, source, values[to], before);
      // The original is gone: what the app made of it goes too, what a person wrote stays.
      if (isBlank(source)) return () => (!isBlank(values[to]) && isOurs(path, values[to]) ? null : values[to]);
      return fill(path, source, values[to], before, { native: !field.perLanguage, field });
    },
  };
}

/* ------------------------------------------------------------- the app */

/** @type {import("../../types/stingray").App} */
export default {
  async run(ctx) {
    const { model, id, event, options, settings, services, input } = ctx;
    const main = model.i18n.defaultLocale;
    const from = input?.from ?? main;
    const asked = input?.locales ?? (options.locales.length ? options.locales : model.i18n.locales);
    const locales = asked.filter((l) => l !== from && model.i18n.locales.includes(l));
    const fields = model.fields.filter((f) => (f.translatable || f.perLanguage) && (!options.fields.length || options.fields.includes(f.name)));

    // As it is now: the event may have waited in the queue while the record changed again.
    const record = await services.records.get(model.name, id);
    if (!record) return void ctx.log("The record is no longer there");
    const stored = await services.records.translations(model.name, id);
    const notes = (await services.records.notes(model.name, id)) ?? {};
    const units = unitsOf(ctx, fields, record, stored, from);
    const hasPrevious = !!ctx.previous && event !== "manual";

    const plans = locales.map((locale) => {
      // Typed by a person together with this change, and published with it.
      const typed = ctx.previous?._draft?.__translations?.[locale] ?? {};
      const p = plan({ notes: notes[locale] ?? {}, overwrite: options.overwrite, hasPrevious });
      return { locale, texts: p.texts, written: p.written, units: units.filter((u) => isBlank(typed[u.field.name])).map((u) => ({ ...u, finish: p.unit(u, from, locale) })) };
    });
    const missing = plans.reduce((n, p) => n + p.texts.length, 0);
    if (input?.check) return { type: "respond", data: { missing, locales: Object.fromEntries(plans.map((p) => [p.locale, p.texts.length])) } };

    const code = (locale) => settings.codes?.[locale] ?? locale;
    const used = {};
    await Promise.all(
      plans.map(async (p) => {
        if (p.texts.length) {
          const { texts, provider, model: name } = await services.ai.translate({ texts: Object.fromEntries(p.texts.entries()), from: code(from), to: code(p.locale), keep: list(settings.keep), about: settings.about || undefined });
          Object.assign(used, { provider, model: name });
          p.done = texts;
          ctx.log(`${from} → ${p.locale}: ${p.texts.length} text(s)`);
        }
      }),
    );

    const data = {};
    const trees = new Map();
    for (const p of plans)
      for (const { field, path, values, tree, finish } of p.units) {
        const value = finish(p.done ?? {});
        if (JSON.stringify(value ?? null) === JSON.stringify(values[p.locale] ?? null)) continue;
        if (field.perLanguage) {
          values[p.locale] = value;
          // The first time, the column was plain text: the tree and the unit are the same object.
          trees.set(field.name, { field, tree });
        } else if (p.locale === main) data[path] = value;
        else ((data._translations ??= {})[p.locale] ??= {})[path] = value;
      }
    for (const [name, { field, tree }] of trees) data[name] = field.type === "json" ? tree : JSON.stringify(tree);
    const answer = event === "manual" && input ? [{ type: "respond", data: { translated: missing, ...used } }] : [];
    if (!Object.keys(data).length) return ctx.log("Nothing to translate"), answer;

    // These columns are written whole: a language somebody typed in the meantime would be lost.
    const now = await services.records.get(model.name, id);
    if (!now || fields.some((f) => JSON.stringify(now[f.name] ?? null) !== JSON.stringify(record[f.name] ?? null))) {
      if (event === "manual") throw Object.assign(new Error("The record was changed while it was being translated: try again"), { retry: false });
      return void ctx.log("The record was changed in the meantime: that change is translated on its own");
    }
    const mine = new Set(fields.map((f) => f.name));
    const next = { ...(await services.records.notes(model.name, id)) };
    for (const p of plans) next[p.locale] = { ...Object.fromEntries(Object.entries(next[p.locale] ?? {}).filter(([path]) => !mine.has(path.split(".")[0]))), ...p.written };
    await services.records.setNotes(model.name, id, next);
    return [{ type: "update", data }, ...answer];
  },
};
