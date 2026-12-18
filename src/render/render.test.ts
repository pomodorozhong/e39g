import { access, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { main } from "../cli.js";
import { draftKanban } from "../kanban/draft.js";
import { sampleBoard } from "../kanban/fixtures.js";
import { findChrome, renderDrawing } from "./render.js";

// These tests drive a real headless Chrome on the built render page, so they
// need `npm run build` and a Chrome or Chromium; without either they are skipped.
const appDir = fileURLToPath(new URL("../../dist/editor-app/", import.meta.url));
const built = await access(join(appDir, "render.html")).then(
  () => true,
  () => false,
);
const chrome = await findChrome().catch(() => undefined);
const canRender = built && !!chrome;

async function drawing() {
  const dir = await mkdtemp(join(tmpdir(), "e39g-render-"));
  const file = join(dir, "board.excalidraw");
  await writeFile(file, JSON.stringify(draftKanban(sampleBoard())));
  return { dir, file };
}

/** Width and height from a PNG's header. */
const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/** The browser profiles e39g render has left in the temp folder. */
const profiles = async () => (await readdir(tmpdir())).filter((name) => name.startsWith("e39g-chrome-"));

test.skipIf(!canRender)("draws a PNG with Excalidraw's export, at the asked scale, and leaves no browser profile behind", { timeout: 60_000 }, async () => {
  const { file } = await drawing();
  const before = await profiles();
  const one = await renderDrawing({ file, format: "png", scale: 1, appDir });
  const two = await renderDrawing({ file, format: "png", scale: 2, appDir });
  expect((await profiles()).filter((name) => !before.includes(name))).toEqual([]);
  expect(one.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(pngSize(one).width).toBeGreaterThan(300);
  expect(pngSize(two).width).toBe(pngSize(one).width * 2);
});

test.skipIf(!canRender)("draws an SVG that Excalidraw marks as its own", { timeout: 60_000 }, async () => {
  const { file } = await drawing();
  const svg = (await renderDrawing({ file, format: "svg", appDir })).toString("utf8");
  expect(svg).toMatch(/^<svg/);
  expect(svg).toContain("svg-source:excalidraw");
});

test.skipIf(!canRender)("reports the page's error for a file that isn't a drawing", { timeout: 60_000 }, async () => {
  const { dir } = await drawing();
  const file = join(dir, "empty.excalidraw");
  await writeFile(file, JSON.stringify({ type: "excalidraw", elements: [] }));
  await expect(renderDrawing({ file, format: "png", appDir })).rejects.toThrow("The drawing is empty.");
});

test("says what to do when no browser is found", async () => {
  await expect(findChrome("/no/such/chrome")).rejects.toThrow("No browser at /no/such/chrome.");
  const { file } = await drawing();
  const errors: string[] = [];
  const log = console.error;
  console.error = (...a: unknown[]) => void errors.push(a.join(" "));
  try {
    expect(await main(["render", file, "--chrome", "/no/such/chrome"])).toBe(2);
  } finally {
    console.error = log;
  }
  expect(errors.join("\n")).toContain("No browser at /no/such/chrome.");
  expect(await readFile(file, "utf8")).toContain("excalidraw");
});
