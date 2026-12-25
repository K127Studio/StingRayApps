import { compose } from "./line.js";
import { bucket } from "./s3.js";

/** Rewriting a bigger file for every line is slow: from here on, lines get a file of their own next to it. */
const MAX_FILE = 5_000_000;
const TRIES = 8;

const join = (...parts) => parts.flatMap((p) => String(p ?? "").split("/")).filter((p) => p && p !== "." && p !== "..").join("/");

/** Adds a line without losing the ones written meanwhile: the write counts only if the file is still the one we read. */
async function append(store, key, line, type, retrying) {
  for (let i = 0; i < TRIES; i++) {
    const file = await store.get(key);
    // The last try may have written it and failed right after.
    if (file && retrying && file.text.split("\n").includes(line)) return true;
    if (file && file.text.length > MAX_FILE) return false;
    if (await store.put(key, `${file?.text ?? ""}${line}\n`, type, file ? { "if-match": file.etag } : { "if-none-match": "*" })) return true;
    await new Promise((r) => setTimeout(r, 50 * 2 ** i * (0.5 + Math.random())));
  }
  throw new Error("Too many changes at once for one file. Try one file for each change");
}

/** @type {import("../../types/stingray").App} */
export default {
  async test(ctx) {
    const store = bucket(ctx);
    const key = join(ctx.settings.folder, "test.txt");
    const text = `Stingray wrote this at ${new Date().toISOString()}\n`;
    await store.put(key, text, "text/plain");
    if ((await store.get(key))?.text !== text) throw new Error("The test file could not be read back");
    return `Wrote and read ${key}`;
  },

  async run(ctx) {
    const { options, settings, model, id, event, at, attempt } = ctx;
    const store = bucket(ctx);
    const line = compose(ctx);
    const [ext, type] = options.format === "text" ? ["log", "text/plain; charset=utf-8"] : ["jsonl", "application/x-ndjson"];
    const day = at.slice(0, 10);
    const folder = join(settings.folder, model.name);
    // Always the same name for the same change, so trying again overwrites instead of repeating.
    const own = join(folder, day, `${at.replace(/[:.]/g, "-")}-${event}-${encodeURIComponent(id)}.${ext}`);
    let key = own;
    if (options.split !== "event") {
      const shared = join(folder, `${day}${options.split === "hour" ? `-${at.slice(11, 13)}` : ""}.${ext}`);
      if (await append(store, shared, line, type, attempt > 1)) key = shared;
    }
    if (key === own) await store.put(own, `${line}\n`, type);
    return { type: "log", message: `${key}: ${line.slice(0, 300)}` };
  },
};
