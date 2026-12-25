import { createHash, createHmac } from "node:crypto";

const sha256 = (body) => createHash("sha256").update(body).digest("hex");
const hmac = (key, text) => createHmac("sha256", key).update(text).digest();
const encode = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** AWS Signature Version 4 for a request without query string. Returns every header to send. */
export function sign({ method, url, headers = {}, body = "", region, accessKeyId, secretAccessKey, date = new Date() }) {
  const { host, pathname } = new URL(url);
  const stamp = date.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const hash = sha256(body);
  const all = { ...headers, host, "x-amz-content-sha256": hash, "x-amz-date": stamp };
  const names = Object.keys(all).sort();
  const signed = names.join(";");
  const canonical = [method, pathname, "", ...names.map((n) => `${n}:${String(all[n]).trim()}`), "", signed, hash].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  const key = [region, "s3", "aws4_request"].reduce(hmac, hmac(`AWS4${secretAccessKey}`, day));
  const signature = createHmac("sha256", key).update(["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n")).digest("hex");
  const { host: _, ...send } = all;
  return { ...send, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope},SignedHeaders=${signed},Signature=${signature}` };
}

/** The bucket in the app's settings: get(key) and put(key, text, condition). */
export function bucket({ settings, services }) {
  const { provider, accountId, bucket: name, accessKeyId, secretAccessKey } = settings;
  const region = provider === "r2" ? "auto" : settings.region.trim();
  const endpoint = provider === "r2" ? `https://${accountId.trim()}.r2.cloudflarestorage.com` : provider === "s3" ? `https://s3.${region}.amazonaws.com` : settings.endpoint.replace(/\/+$/, "");

  async function call(method, key, { headers, body, allow = [] } = {}) {
    const url = `${endpoint}/${[name.trim(), ...key.split("/")].map(encode).join("/")}`;
    const res = await services.fetch(url, { method, headers: sign({ method, url, headers, body, region, accessKeyId: accessKeyId.trim(), secretAccessKey: secretAccessKey.trim() }), body });
    if (res.ok || allow.includes(res.status)) return res;
    const xml = await res.text();
    const part = (tag) => new RegExp(`<${tag}>([^<]*)`).exec(xml)?.[1];
    const error = new Error(`The bucket refused (${part("Code") ?? res.status}): ${part("Message") ?? "no details"}`);
    // Wrong keys, bucket or region: the same again later. Busy or broken: worth another try.
    if (res.status !== 429 && res.status < 500) error.retry = false;
    throw error;
  }

  return {
    /** null when there is no such file. */
    async get(key) {
      const res = await call("GET", key, { allow: [404] });
      const text = await res.text();
      if (res.status !== 404) return { text, etag: res.headers.get("etag") };
      if (text.includes("NoSuchBucket")) throw Object.assign(new Error(`There is no bucket called ${name}`), { retry: false });
      return null;
    },
    /** false when the condition (if-match, if-none-match) no longer holds: someone else wrote first. */
    async put(key, body, type, condition = {}) {
      const res = await call("PUT", key, { body, headers: { "content-type": type, ...condition }, allow: [409, 412] });
      return res.ok;
    },
  };
}
