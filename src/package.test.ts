import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("package.json lets npm publish the package", () => {
  // npm refuses to publish when "private" is truthy, and a string such as "false" is truthy.
  expect(pkg.private === undefined || pkg.private === false).toBe(true);
});

test("package.json ships the CLI with its editor page, schema, skill and examples", () => {
  expect(pkg.bin).toEqual({ e39g: "dist/bin.js" });
  expect(pkg.files).toEqual(expect.arrayContaining(["dist", "schema", "skills", "examples"]));
});
