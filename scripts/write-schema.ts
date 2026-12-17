// Writes schema/kanban.json from the zod schema. With --check, fails if the
// committed file is out of date instead of writing it.
import { readFile, writeFile } from "node:fs/promises";
import { kanbanJsonSchema } from "../src/kanban/schema.js";

const path = new URL("../schema/kanban.json", import.meta.url);
const text = `${JSON.stringify(kanbanJsonSchema(), null, 2)}\n`;
if (process.argv.includes("--check")) {
  const current = await readFile(path, "utf8").catch(() => "");
  if (current !== text) {
    console.error("schema/kanban.json is out of date. Run: npm run schema");
    process.exit(1);
  }
} else {
  await writeFile(path, text);
  console.log("Wrote schema/kanban.json");
}
