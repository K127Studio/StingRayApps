import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runApp } from "../../testing/index.js";
import { describeDevice } from "./line.js";
import { sign } from "./s3.js";

const settings = { provider: "r2", accountId: "acc", bucket: "logs", accessKeyId: "AK", secretAccessKey: "SK" };
const model = { name: "orders", fields: [{ name: "total", type: "integer" }, { name: "note", type: "text" }, { name: "email", type: "string" }] };
const request = {
  id: "r1", at: "2026-01-02T03:04:05.000Z", method: "PATCH", path: "/api/orders/7", host: "cms.test", ip: "203.0.113.7", country: "IT", language: "it", origin: null, referer: null, headers: {},
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  user: { kind: "user", id: 1, email: "ada@example.com", role: "editor", apiKey: null },
};
const at = "2026-01-02T03:04:05.678Z";
const update = { event: "afterUpdate", model, at, request, settings, record: { id: 7, total: 20, note: "a\nb", email: "x@y.z" }, previous: { id: 7, total: 10, note: "a\nb", email: "x@y.z" } };

/** A bucket in memory that honours if-match and if-none-match, like S3 and R2. */
function memory(files = {}, { meanwhile } = {}) {
  const tag = (text) => `"${createHash("md5").update(text).digest("hex")}"`;
  const respond = (url, { method, headers, body }) => {
    const key = decodeURIComponent(new URL(url).pathname).replace("/logs/", "");
    const now = files[key];
    if (method === "GET") return now === undefined ? new Response("<Code>NoSuchKey</Code>", { status: 404 }) : new Response(now, { headers: { etag: tag(now) } });
    if (meanwhile) (files[key] = (files[key] ?? "") + meanwhile), (meanwhile = null);
    const stored = files[key];
    if ((headers["if-none-match"] && stored !== undefined) || (headers["if-match"] && (stored === undefined || headers["if-match"] !== tag(stored)))) return new Response("", { status: 412 });
    files[key] = body;
    return new Response("");
  };
  return { files, respond };
}

test("the signature matches the example in the AWS documentation", () => {
  const { authorization } = sign({
    method: "GET",
    url: "https://examplebucket.s3.amazonaws.com/test.txt",
    headers: { range: "bytes=0-9" },
    region: "us-east-1",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    date: new Date("2013-05-24T00:00:00Z"),
  });
  assert.match(authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});

test("text: fields, request, previous values, always one line", async () => {
  const { files, respond } = memory();
  const message = "{{time}} {{event}} #{{id}} {{ previous.total }}>{{total}} [{{note}}] {{user.email}} {{request.ip}} {{device}} {{changed}} {{nope}}";
  const { log, requests, actions } = await runApp("s3-logger", { ...update, respond, options: { message, format: "text" } });
  assert.deepEqual(files, { "stingray-logs/orders/2026-01-02.log": `${at} update #7 10>20 [a\\nb] ada@example.com 203.0.113.7 Safari on iOS, phone total {{nope}}\n` });
  assert.match(requests[0].url, /^https:\/\/acc\.r2\.cloudflarestorage\.com\/logs\//);
  assert.deepEqual([log, actions[0].type], [["There is no {{nope}}"], "log"]);
});

test("json: everything, without hidden fields", async () => {
  const { files, respond } = memory();
  await runApp("s3-logger", { ...update, respond, options: { message: "{{email}}", hide: ["email"] } });
  const text = files["stingray-logs/orders/2026-01-02.jsonl"];
  const line = JSON.parse(text);
  assert.deepEqual([line.message, line.record.email, line.record.total, line.changes, line.request.ip, line.user.role], ["[hidden]", "[hidden]", 20, { total: { from: 10, to: 20 } }, "203.0.113.7", "editor"]);
  assert.ok(!text.includes("x@y.z"));
});

test("a deleted record is logged from what it was; no request (scheduled) is fine", async () => {
  const { files, respond } = memory();
  await runApp("s3-logger", { ...update, event: "afterDelete", record: null, request: null, respond, options: { message: "{{event}} {{total}} {{request.ip}} {{user.email}}", format: "text" } });
  assert.equal(Object.values(files)[0], "delete 10 - -\n");
});

test("lines written at the same moment are not lost, a repeated run does not double them", async () => {
  const key = "stingray-logs/orders/2026-01-02.log";
  const { files, respond } = memory({ [key]: "one\n" }, { meanwhile: "two\n" });
  const options = { message: "three", format: "text" };
  await runApp("s3-logger", { ...update, respond, options });
  assert.equal(files[key], "one\ntwo\nthree\n");
  await runApp("s3-logger", { ...update, respond, options, attempt: 2 });
  assert.equal(files[key], "one\ntwo\nthree\n");
});

test("one file for each change, and next to a file that got too big", async () => {
  const own = "stingray-logs/orders/2026-01-02/2026-01-02T03-04-05-678Z-afterUpdate-7.log";
  const each = memory();
  await runApp("s3-logger", { ...update, respond: each.respond, options: { message: "x", format: "text", split: "event" } });
  assert.deepEqual(each.files, { [own]: "x\n" });
  const big = memory({ "stingray-logs/orders/2026-01-02.log": "x".repeat(5_000_001) });
  await runApp("s3-logger", { ...update, respond: big.respond, options: { message: "x", format: "text" } });
  assert.equal(big.files[own], "x\n");
});

test("wrong keys are final, a busy bucket is not", async () => {
  const run = (status) => runApp("s3-logger", { ...update, respond: () => new Response("<Error><Code>SignatureDoesNotMatch</Code><Message>No</Message></Error>", { status }) });
  await assert.rejects(run(403), (e) => e.retry === false && /SignatureDoesNotMatch/.test(e.message));
  await assert.rejects(run(503), (e) => e.retry === undefined);
});

test("devices", () => {
  assert.equal(describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0").device, "Edge on Windows, desktop");
  assert.equal(describeDevice("curl/8.4.0").device, "curl");
  assert.equal(describeDevice(null).device, null);
});
