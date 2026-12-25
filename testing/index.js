import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { appFolder } from "../tools/lib.js";

/**
 * Runs an app without Stingray. Nothing leaves your computer: every HTTP call goes to `respond`,
 * which returns an object (sent back as JSON) or a Response. The AI is a pretend one, or yours: `ai`.
 */

async function load(id) {
  const dir = appFolder(id);
  return { manifest: JSON.parse(readFileSync(join(dir, "app.json"), "utf8")), app: (await import(pathToFileURL(join(dir, "index.js")).href)).default };
}

const defaults = (inputs = [], given = {}) => ({ ...Object.fromEntries(inputs.map((f) => [f.key, f.default ?? (["fields", "locales", "multiselect"].includes(f.type) ? [] : null)])), ...given });

function allowed(network = [], settings, host) {
  return network.some((h) => {
    const key = /^\{settings\.(\w+)\}$/.exec(h)?.[1];
    if (key) return settings[key] && new URL(settings[key]).hostname === host;
    return h === "*" || h === host || (h.startsWith("*.") && host.endsWith(h.slice(1)));
  });
}

const fullModel = (m) => ({ primaryKey: "id", relations: [], drafts: false, softDelete: false, ...m, i18n: { enabled: false, locales: ["en"], defaultLocale: "en", ...m.i18n } });

function services(manifest, settings, { respond, records = {}, translations = {}, models = [], model, record, notes: remembered = {}, ai = {}, onQuery }) {
  const notes = structuredClone(remembered);
  const requests = [];
  const asked = [];
  const useAi = (kind, answer) => async (request) => {
    need(permissions.ai, "use the AI");
    asked.push({ kind, ...request });
    return { provider: "test", model: "test", ...(await (ai[kind] ?? answer)(request)) };
  };
  const writes = [];
  const { permissions } = manifest;
  const need = (ok, what) => {
    if (!ok) throw Object.assign(new Error(`This app has no permission to ${what}`), { retry: false });
  };
  const read = () => need(["read", "write"].includes(permissions.records), "read records");
  const write = (type, value) => (need(permissions.records === "write", "change records"), writes.push({ type, ...value }), value.data ?? {});
  return {
    requests,
    writes,
    asked,
    notes,
    api: {
      async fetch(url, init = {}) {
        const { hostname } = new URL(url);
        need(allowed(permissions.network, settings, hostname), `call ${hostname}`);
        requests.push({ url: String(url), ...init });
        if (!respond) throw new Error(`The app called ${url}: pass "respond" to answer it`);
        const answer = await respond(String(url), init);
        return answer instanceof Response ? answer : new Response(JSON.stringify(answer ?? {}), { headers: { "content-type": "application/json" } });
      },
      records: {
        model: async (name) => {
          read();
          const found = models.find((m) => m.name === name);
          if (!found) throw new Error(`There is no model "${name}": pass it in "models"`);
          return fullModel(found);
        },
        query: async (model, payload) => (read(), onQuery?.(model, payload), { data: structuredClone(records[model] ?? []), meta: {} }),
        get: async (name, id) => (read(), structuredClone((records[name] ?? (name === model?.name && record ? [record] : [])).find((r) => r.id === id) ?? null)),
        translations: async () => (read(), structuredClone(translations)),
        create: async (model, data) => ({ id: writes.length + 1, ...write("create", { model, data }) }),
        update: async (model, id, data) => write("update", { model, id, data }),
        delete: async (model, id) => void write("delete", { model, id }),
        publish: async (model, id) => write("publish", { model, id }),
        notes: async (model, id) => structuredClone(notes[`${model}/${id}`] ?? null),
        setNotes: async (model, id, value) => void (notes[`${model}/${id}`] = structuredClone(value)),
      },
      ai: {
        generate: useAi("generate", ({ keys }) => (keys ? { values: Object.fromEntries(keys.map((k) => [k, `A ${k}`])) } : { text: "A text" })),
        translate: useAi("translate", ({ texts, to }) => ({ texts: Object.fromEntries(Object.entries(texts).map(([k, t]) => [k, `[${to}] ${t}`])) })),
      },
      email: { send: async (message) => (need(permissions.email, "send email"), void writes.push({ type: "email", ...message })) },
      media: { upload: async ({ data, ...file }) => (need(permissions.media, "add media"), writes.push({ type: "media", ...file, size: data.byteLength }), { id: writes.length, ...file }) },
      settings: { save: async (values) => void (Object.assign(settings, values), writes.push({ type: "settings", values })) },
    },
  };
}

/**
 * @param {string} id  Folder name in apps/
 * @param {{ event: string, model: object, record?: object, previous?: object, data?: object, settings?: object, options?: object,
 *   models?: object[], request?: object, at?: string, attempt?: number, translations?: object, records?: Record<string, object[]>, respond?: (url: string, init: RequestInit) => unknown,
 *   input?: unknown, notes?: Record<string, unknown>, onQuery?: (model: string, payload?: object) => void, ai?: { generate?: (request: object) => object, translate?: (request: object) => object } }} input
 * @returns what run() returned (actions, always a list), its log, the HTTP requests, what it asked the AI (asked), what it wrote through services
 *   and what it remembers about records (notes, by "model/id")
 */
export async function runApp(id, input) {
  const { manifest, app } = await load(id);
  const { event, record = null, previous = null, data = null } = input;
  const settings = defaults(manifest.settings, input.settings);
  const { api, requests, writes, asked, notes } = services(manifest, settings, input);
  const model = fullModel(input.model);
  const [next, old] = data ? [data, record] : [record, previous];
  const log = [];
  class Reject extends Error {}
  let result;
  try {
    result = await app.run({
      app: { id: manifest.id, version: manifest.version },
      event,
      model,
      id: (record ?? previous)?.[model.primaryKey] ?? null,
      record,
      previous,
      data,
      changed: Object.keys(next ?? {}).filter((k) => JSON.stringify(next[k] ?? null) !== JSON.stringify(old?.[k] ?? null)),
      settings,
      options: defaults(manifest.options, input.options),
      input: input.input ?? null,
      at: input.at ?? new Date().toISOString(),
      request: manifest.permissions.request ? (input.request ?? null) : null,
      attempt: input.attempt ?? 1,
      signal: new AbortController().signal,
      services: api,
      log: (m) => void log.push(String(m)),
      reject: (m) => {
        throw new Reject(m);
      },
    });
  } catch (error) {
    if (!(error instanceof Reject)) throw error;
    result = { type: "reject", message: error.message };
  }
  const actions = [result].flat().filter(Boolean);
  for (const a of actions) if (typeof a.type !== "string") throw new Error(`run() returned something that is not an action: ${JSON.stringify(a)}`);
  return { actions, log, requests, writes, asked, notes };
}

/** Runs connect() as if the admin had just come back with these params. */
export async function connectApp(id, { params, settings: given, ...input }) {
  const { manifest, app } = await load(id);
  const settings = defaults(manifest.settings, given);
  const { api, requests } = services(manifest, settings, input);
  const saved = await app.connect({ params, redirectUri: "https://cms.test/app-connect/callback", codeVerifier: "verifier", settings, services: api, signal: new AbortController().signal });
  for (const key of Object.keys(saved)) if (!manifest.connect.saves.includes(key)) throw new Error(`connect() returned "${key}", which is not in connect.saves`);
  return { saved, requests };
}
