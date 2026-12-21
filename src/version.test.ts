import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { readVersion } from "./version.js";

test("a build's version.json wins over a package.json changed since", async () => {
  const root = await mkdtemp(join(tmpdir(), "e39g-version-"));
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "e39g", version: "9.9.9" }));
  const dist = pathToFileURL(join(root, "dist") + "/");
  expect(readVersion(dist)).toBe("9.9.9");
  await writeFile(join(root, "dist", "version.json"), JSON.stringify({ version: "0.1.0" }));
  expect(readVersion(dist)).toBe("0.1.0");
});
