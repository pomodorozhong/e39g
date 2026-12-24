import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { cliEnv } from "./cli.js";

test("draws with the fonts in the built editor page, unless told where to get them", async () => {
  const appDir = await mkdtemp(join(tmpdir(), "e39g-fonts-"));
  expect(cliEnv({}, appDir).EXCALIDRAW_FONTS_URL).toBeUndefined();
  await mkdir(join(appDir, "fonts"));
  expect(cliEnv({}, appDir).EXCALIDRAW_FONTS_URL).toBe(appDir);
  expect(cliEnv({ EXCALIDRAW_FONTS_URL: "none" }, appDir).EXCALIDRAW_FONTS_URL).toBe("none");
});
