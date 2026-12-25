/** "Chrome on Windows, desktop", from the User-Agent. Good enough to read a log, not to identify anybody. */
export function describeDevice(agent) {
  if (!agent) return { device: null, browser: null, os: null };
  const first = (list) => list.find(([, re]) => re.test(agent))?.[0] ?? null;
  const os = first([["iOS", /iPhone|iPad|iPod/], ["Android", /Android/], ["Windows", /Windows/], ["macOS", /Mac OS X|Macintosh/], ["ChromeOS", /CrOS/], ["Linux", /Linux/]]);
  const browser = first([["Edge", /Edg/], ["Opera", /OPR\/|Opera/], ["Samsung Internet", /SamsungBrowser/], ["Firefox", /Firefox|FxiOS/], ["Chrome", /Chrome|CriOS/], ["Safari", /Safari/]]);
  // Scripts and servers: "curl/8.4.0", "node", "axios/1.6"
  if (!browser) return { device: /bot|crawl|spider/i.test(agent) ? "bot" : agent.split(/[\s/]/)[0], browser: null, os };
  const kind = /iPad|Tablet/.test(agent) || (os === "Android" && !/Mobile/.test(agent)) ? "tablet" : /Mobi|iPhone|iPod/.test(agent) ? "phone" : "desktop";
  return { device: `${browser} on ${os ?? "unknown"}, ${kind}`, browser, os };
}

/** Everything that can be written in a line, without the hidden fields. */
export function details({ event, model, id, record, previous, changed, request, at, options }) {
  const clean = (row) => {
    if (!row) return null;
    const { _draft, ...rest } = row;
    for (const f of options.hide) if (f in rest) rest[f] = "[hidden]";
    return rest;
  };
  const before = clean(previous);
  const now = clean(record) ?? before;
  const { user = null, ...from } = request ?? {};
  return {
    time: at,
    // afterCreate: create
    event: event.replace(/^after/, "").toLowerCase(),
    model: model.name,
    id,
    changed: record && previous ? changed.filter((f) => !f.startsWith("_") || f === "_status") : [],
    user,
    request: request ? from : null,
    ...describeDevice(request?.userAgent),
    record: now,
    previous: before,
  };
}

/** Replaces {{name}}: first what this app offers, then the fields of the record. Unknown names stay as written. */
export function fill(template, info, model, unknown) {
  const fields = new Set([...model.fields.map((f) => f.name), ...Object.keys(info.record ?? {})]);
  return template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (written, path) => {
    const parts = path.split(".");
    let value;
    if (Object.hasOwn(info, parts[0])) value = info;
    else if (fields.has(parts[0])) value = info.record;
    else return unknown(path), written;
    for (const p of parts) value = value !== null && typeof value === "object" && Object.hasOwn(value, p) ? value[p] : null;
    if (value === null || value === undefined || value === "") return "-";
    if (Array.isArray(value) && value.every((v) => typeof v !== "object")) return value.join(", ") || "-";
    return typeof value === "object" ? JSON.stringify(value) : String(value);
  });
}

/** One line, whatever the record holds: a value with a line break must not look like two log lines. */
export const oneLine = (text) => text.replace(/\r\n|[\r\n\u2028\u2029]/g, "\\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

export function compose(ctx) {
  const { options, model } = ctx;
  const info = details(ctx);
  const message = oneLine(fill(options.message, info, model, (name) => ctx.log(`There is no {{${name}}}`)));
  if (options.format === "text") return message;
  const { record, previous, request, changed, ...basics } = info;
  const has = (part) => options.include.includes(part);
  return JSON.stringify({
    message,
    ...basics,
    ...(has("request") ? { request } : {}),
    ...(has("record") ? { record } : {}),
    ...(has("changes") ? { changes: Object.fromEntries(changed.map((f) => [f, { from: previous[f] ?? null, to: record[f] ?? null }])) } : {}),
  });
}
