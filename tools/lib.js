import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));
export const appFolder = (id) => join(root, "apps", id);
export const appIds = () => readdirSync(join(root, "apps")).filter((d) => statSync(join(root, "apps", d)).isDirectory());
export const schema = JSON.parse(readFileSync(join(root, "app.schema.json"), "utf8"));

/** The files that ship with an app: everything but tests and dotfiles. */
export function appFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(dir, join(f.parentPath, f.name)).replaceAll("\\", "/"))
    .filter((f) => !f.endsWith(".test.js") && !f.split("/").some((part) => part.startsWith(".")))
    .sort();
}

/** The part of JSON Schema that app.schema.json uses. */
function validate(value, s, at, errors) {
  if (s.anyOf) {
    const tries = s.anyOf.map((x) => validate(value, x, at, []));
    if (!tries.some((t) => !t.length)) errors.push(...tries[0]);
    return errors;
  }
  if (s.enum && !s.enum.includes(value)) errors.push(`${at} must be one of: ${s.enum.join(", ")}`);
  const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  if (s.type && s.type !== type) return errors.push(`${at} must be ${s.type === "array" ? "a list" : `of type ${s.type}`}`), errors;
  if (s.type === "string" && !value.trim()) errors.push(`${at} is empty`);
  if (s.pattern && !new RegExp(s.pattern).test(value)) errors.push(`${at} "${value}" must match ${s.pattern}`);
  if (type === "array") {
    if (value.length < (s.minItems ?? 0) || value.length > (s.maxItems ?? Infinity)) errors.push(`${at} has the wrong number of items`);
    if (s.items) value.forEach((v, i) => validate(v, s.items, `${at}[${i}]`, errors));
  } else if (type === "object") {
    for (const key of s.required ?? []) if (!(key in value)) errors.push(`${at}.${key} is missing`);
    for (const [key, v] of Object.entries(value)) {
      const child = s.properties?.[key] ?? s.additionalProperties;
      if (child === false) errors.push(`${at}.${key} is not a known property`);
      else if (child) validate(v, child, `${at}.${key}`, errors);
    }
  }
  return errors;
}

/** Problems of an app.json: its shape, then what refers to something else in it. `files`: the app's files. */
export function checkManifest(m, files) {
  const errors = validate(m, schema, "app.json", []);
  if (errors.length) return errors;
  const settings = m.settings ?? [];
  const byKey = new Map(settings.map((f) => [f.key, f]));
  for (const [name, list] of [["settings", settings], ["options", m.options ?? []]]) {
    const keys = list.map((f) => f.key);
    for (const f of list) {
      if (keys.filter((k) => k === f.key).length > 1) errors.push(`${name}: "${f.key}" is there twice`);
      if (["select", "multiselect"].includes(f.type) && !f.options?.length) errors.push(`${name}.${f.key} needs options`);
      if (f.type === "secret" && f.default !== undefined) errors.push(`${name}.${f.key}: a secret cannot have a default, everybody could read it`);
      for (const other of Object.keys(f.showIf ?? {})) if (!list.some((x) => x.key === other && other !== f.key && x.type !== "secret")) errors.push(`${name}.${f.key}: showIf names an unknown input "${other}"`);
      if (f.of !== undefined && !list.some((x) => x.key === f.of && x.type === "model")) errors.push(`${name}.${f.key}: "of" must name an input of type model`);
      for (const e of f.events ?? []) if (!m.events.includes(e)) errors.push(`${name}.${f.key}: ${e} is not one of the app's events`);
    }
  }
  for (const e of m.defaultEvents ?? []) if (!m.events.includes(e)) errors.push(`defaultEvents: ${e} is not in events`);
  for (const h of m.permissions.network ?? []) {
    const key = /^\{settings\.(\w+)\}$/.exec(h)?.[1];
    if (key && byKey.get(key)?.type !== "url") errors.push(`permissions.network: "${key}" must be a setting of type url`);
  }
  for (const key of m.connect?.saves ?? []) if (!byKey.has(key)) errors.push(`connect.saves: there is no setting "${key}"`);
  for (const [name, text] of Object.entries(m.connect?.params ?? {}))
    for (const [, key] of text.matchAll(/\{settings\.(\w+)\}/g)) if (!byKey.has(key) || byKey.get(key).type === "secret") errors.push(`connect.params.${name}: "${key}" must be a setting that is not secret`);
  for (const image of [m.icon, ...(m.screenshots ?? [])]) if (!files.includes(image)) errors.push(`${image} is missing`);
  if (!files.includes("index.js")) errors.push("index.js is missing");
  return errors;
}

/** Problems of the code that can be seen without running it. */
export function checkCode(dir, files) {
  const errors = [];
  for (const f of files.filter((x) => /\.m?js$/.test(x))) {
    const code = readFileSync(join(dir, f), "utf8");
    for (const [, name] of code.matchAll(/^\s*(?:import\s+(?:[\w$*{},\s]+\sfrom\s*)?|export\s+[\w$*{},\s]+\sfrom\s*)["']([^"']+)["']/gm)) if (!/^(node:|\.\.?\/)/.test(name)) errors.push(`${f} imports "${name}": an app must carry all its code, bundle it in`);
    if (/(?<![\w.])fetch\(/.test(code)) errors.push(`${f} calls fetch() directly: use services.fetch, which respects permissions.network`);
  }
  return errors;
}

export function fail(message) {
  console.error(message);
  process.exit(1);
}
