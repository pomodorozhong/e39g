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

test("the skill never asks for a newer e39g than this one", () => {
  const skill = readFileSync(new URL("../skills/drafting-excalidraw-boards/SKILL.md", import.meta.url), "utf8");
  const needed = skill.match(/needs e39g (\d+)\.(\d+)\.(\d+) or later/);
  expect(needed, "SKILL.md names the lowest e39g version it needs").not.toBeNull();
  const [major, minor, patch] = pkg.version.split(".").map(Number);
  const [nMajor, nMinor, nPatch] = needed!.slice(1).map(Number);
  expect(major * 1e6 + minor * 1e3 + patch).toBeGreaterThanOrEqual(nMajor * 1e6 + nMinor * 1e3 + nPatch);
});
