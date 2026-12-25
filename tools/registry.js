import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appFiles, appFolder, appIds, checkManifest, fail, root } from "./lib.js";

/**
 * npm run registry            writes registry.json, the catalog Stingray reads
 * npm run registry -- --check fails if it is not up to date
 *
 * Apps in apps/ are listed as official. An app in a vendor's repository is listed by vendors/<id>.json:
 * { "base": "https://raw.githubusercontent.com/<owner>/<repo>/<commit>/", "files": ["app.json", "index.js", "icon.svg"] }
 */
const sha256 = (body) => createHash("sha256").update(body).digest("hex");
const TEXT = /\.(m?js|json|svg|md|txt)$/;

const entries = [];
async function add(id, base, files, read, official) {
  const bodies = await Promise.all(files.map(read));
  const problems = [];
  const manifest = files.includes("app.json") ? JSON.parse(bodies[files.indexOf("app.json")].toString("utf8")) : fail(`${id}: app.json is missing`);
  if (manifest.id !== id) problems.push(`the id is ${manifest.id}`);
  problems.push(...checkManifest(manifest, files));
  if (problems.length) fail(`${id}:\n  ${problems.join("\n  ")}`);
  delete manifest.$schema;
  entries.push({ manifest, base, official, files: files.map((path, i) => ({ path, sha256: sha256(bodies[i]) })) });
}

for (const id of appIds()) {
  const dir = appFolder(id);
  await add(id, `apps/${id}/`, appFiles(dir), async (f) => {
    const body = readFileSync(join(dir, f));
    // GitHub serves what is committed, with LF: hash the same thing on Windows.
    return TEXT.test(f) ? Buffer.from(body.toString("utf8").replaceAll("\r\n", "\n")) : body;
  }, true);
}
for (const file of readdirSync(join(root, "vendors")).filter((f) => f.endsWith(".json"))) {
  const id = file.slice(0, -5);
  const { base, files } = JSON.parse(readFileSync(join(root, "vendors", file), "utf8"));
  if (entries.some((e) => e.manifest.id === id)) fail(`${id} is in apps/ and in vendors/`);
  if (!/^https:\/\/.+\/$/.test(base)) fail(`vendors/${file}: "base" must start with https:// and end with /`);
  await add(id, base, files, async (f) => {
    const res = await fetch(new URL(f, base), { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) fail(`${id}: ${f} answered ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }, false);
}
entries.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));

/* Installed copies are told apart by version: the same number must always mean the same files. */
let published = [];
try {
  published = JSON.parse(execFileSync("git", ["show", `${process.env.REGISTRY_BASE || "HEAD"}:registry.json`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).apps;
} catch {
  // Nothing published yet.
}
for (const { manifest, files } of entries) {
  const before = published.find((e) => e.manifest.id === manifest.id);
  if (before?.manifest.version === manifest.version && JSON.stringify(before.files) !== JSON.stringify(files)) fail(`${manifest.id} changed but is still version ${manifest.version}: raise "version" in its app.json`);
}

const text = `${JSON.stringify({ name: "Stingray Apps", apps: entries }, null, 1)}\n`;
const out = join(root, "registry.json");
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(out, "utf8").replaceAll("\r\n", "\n");
  } catch {}
  if (current !== text) fail("registry.json is not up to date: run npm run registry and commit it");
  console.log("registry.json is up to date");
} else {
  writeFileSync(out, text);
  console.log(`registry.json: ${entries.map((e) => `${e.manifest.id} ${e.manifest.version}`).join(", ")}`);
}
