import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { appFolder, fail } from "./lib.js";

/* npm run link <id> <Stingray project>: the app shows up in that project's admin, straight from this folder. */
const [id, project] = process.argv.slice(2);
if (!id || !project) fail("Usage: npm run link <app> <folder of your Stingray project>");
if (!existsSync(join(appFolder(id), "app.json"))) fail(`There is no apps/${id}`);
if (!existsSync(resolve(project, "package.json"))) fail(`${resolve(project)} is not a Stingray project`);
const apps = resolve(project, "extensions", "apps");
const link = join(apps, id);
if (existsSync(link)) fail(`${link} exists already`);
mkdirSync(apps, { recursive: true });
// "junction" works on Windows without administrator rights; other systems ignore it.
symlinkSync(appFolder(id), link, "junction");
console.log(`Linked. Open Apps in the admin and install it; edits to index.js work from the next run.\nTo undo, delete ${link}`);
