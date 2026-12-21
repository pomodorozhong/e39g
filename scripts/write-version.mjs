// Records the version from package.json in dist/version.json, so `e39g --version` reports the version this dist/
// was built from, even after a `git pull` that changed package.json without a rebuild.
import { readFile, writeFile } from "node:fs/promises";

const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
await writeFile(new URL("../dist/version.json", import.meta.url), `${JSON.stringify({ version })}\n`);
