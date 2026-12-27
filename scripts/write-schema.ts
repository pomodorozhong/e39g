// Writes the JSON schemas in schema/ from the zod schemas. With --check, fails
// if a committed file is out of date instead of writing it.
import { readFile, writeFile } from "node:fs/promises";
import { dependenciesJsonSchema } from "../src/dependencies/schema.js";
import { ganttJsonSchema } from "../src/gantt/schema.js";
import { impactUrgencyJsonSchema } from "../src/impact-urgency/schema.js";
import { kanbanJsonSchema } from "../src/kanban/schema.js";

const schemas = { "kanban.json": kanbanJsonSchema(), "dependencies.json": dependenciesJsonSchema(), "impact-urgency.json": impactUrgencyJsonSchema(), "gantt.json": ganttJsonSchema() };
let stale = false;
for (const [name, schema] of Object.entries(schemas)) {
  const path = new URL(`../schema/${name}`, import.meta.url);
  const text = `${JSON.stringify(schema, null, 2)}\n`;
  if (process.argv.includes("--check")) {
    const current = await readFile(path, "utf8").catch(() => "");
    if (current !== text) {
      console.error(`schema/${name} is out of date. Run: npm run schema`);
      stale = true;
    }
  } else {
    await writeFile(path, text);
    console.log(`Wrote schema/${name}`);
  }
}
if (stale) process.exit(1);
