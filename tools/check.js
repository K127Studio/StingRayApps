import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { appFiles, appFolder, appIds, checkCode, checkManifest } from "./lib.js";

/* npm run check [app]: everything that would stop an app from being listed or installed. */
const ids = process.argv[2] ? [process.argv[2]] : appIds();
let bad = 0;
for (const id of ids) {
  const errors = [];
  try {
    const dir = appFolder(id);
    const files = appFiles(dir);
    const manifest = JSON.parse(readFileSync(join(dir, "app.json"), "utf8"));
    errors.push(...checkManifest(manifest, files), ...checkCode(dir, files));
    if (manifest.id !== id) errors.push(`the folder is called ${id} but the id is ${manifest.id}`);
    if (!errors.length) {
      const app = (await import(pathToFileURL(join(dir, "index.js")).href)).default;
      if (typeof app?.run !== "function") errors.push("index.js must have: export default { run(ctx) {} }");
      if (manifest.connect && typeof app?.connect !== "function") errors.push('app.json has "connect" but index.js has no connect()');
    }
  } catch (error) {
    errors.push(error.message);
  }
  console.log(`${errors.length ? "✖" : "✔"} ${id}`);
  for (const e of errors) console.log(`    ${e}`);
  bad += errors.length;
}
if (bad) process.exitCode = 1;
