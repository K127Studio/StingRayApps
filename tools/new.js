import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appFolder, fail, root } from "./lib.js";

/* npm run new <id> [basic|vendor] */
const [id, template = "basic"] = process.argv.slice(2);
const from = join(root, "templates", template);
if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(id ?? "")) fail("Usage: npm run new <id> [basic|vendor]\nThe id has lowercase letters, digits and dashes, like order-mail");
if (!existsSync(from)) fail(`No template "${template}". There are: ${readdirSync(join(root, "templates")).join(", ")}`);
if (existsSync(appFolder(id))) fail(`apps/${id} exists already`);
const name = id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
mkdirSync(appFolder(id));
for (const f of readdirSync(from)) writeFileSync(join(appFolder(id), f), readFileSync(join(from, f), "utf8").replaceAll("{{id}}", id).replaceAll("{{name}}", name));
console.log(`apps/${id} is ready.

  npm run check ${id}
  node --test apps/${id}/index.test.js
  npm run link ${id} <folder of your Stingray project>   try it in the admin`);
