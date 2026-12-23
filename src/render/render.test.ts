import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { main } from "../cli.js";
import { hasBrowser, sampleDrawing } from "./fixtures.js";

// Most of these draw in a real browser, through Excalidraw's CLI.
const canRender = await hasBrowser();
const slow = { timeout: 90_000 };

let errors: string[];
beforeEach(() => {
  errors = [];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation((...a) => void errors.push(a.join(" ")));
});
afterEach(() => vi.restoreAllMocks());

/** Width and height from a PNG's header. */
const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

test.skipIf(!canRender)("draws a PNG next to the drawing, at twice the size unless told otherwise", slow, async () => {
  const { dir, file } = await sampleDrawing();
  const single = join(dir, "single.png");
  expect(await main(["render", file])).toBe(0);
  expect(await main(["render", file, "--scale", "1", "-o", single])).toBe(0);
  const [two, one] = [await readFile(join(dir, "board.png")), await readFile(single)];
  expect(one.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(pngSize(one).width).toBeGreaterThan(300);
  expect(pngSize(two).width).toBe(pngSize(one).width * 2);
});

test.skipIf(!canRender)("draws light unless --dark is given, whatever the drawing was saved with", slow, async () => {
  const { dir, file } = await sampleDrawing();
  const scene = JSON.parse(await readFile(file, "utf8"));
  await writeFile(file, JSON.stringify({ ...scene, appState: { ...scene.appState, exportWithDarkMode: true } }));
  const [light, dark] = [join(dir, "light.svg"), join(dir, "dark.svg")];
  expect(await main(["render", file, "-o", light])).toBe(0);
  expect(await main(["render", file, "-o", dark, "--dark"])).toBe(0);
  const background = async (path: string) => (await readFile(path, "utf8")).match(/<rect[^>]*fill="([^"]+)"/)?.[1];
  expect(await background(light)).toBe(scene.appState.viewBackgroundColor);
  expect(await background(dark)).not.toBe(scene.appState.viewBackgroundColor);
});

test.skipIf(!canRender)("draws an SVG with its font inside", slow, async () => {
  const { dir, file } = await sampleDrawing();
  expect(await main(["render", file, "--svg"])).toBe(0);
  const svg = await readFile(join(dir, "board.svg"), "utf8");
  expect(svg).toContain("<svg");
  expect(svg).toMatch(/font-family: *Nunito/);
  expect(svg).toContain("data:font/woff2");
});

test.skipIf(!canRender)("says why a file can't be drawn, and writes no picture", slow, async () => {
  const { dir } = await sampleDrawing();
  const file = join(dir, "empty.excalidraw");
  await writeFile(file, JSON.stringify({ type: "excalidraw", elements: [] }));
  expect(await main(["render", file])).toBe(2);
  expect(errors.join("\n")).toContain("empty scene");
  await expect(access(join(dir, "empty.png"))).rejects.toThrow();
});

test("says so when there is no browser at --chrome", slow, async () => {
  const { file } = await sampleDrawing();
  expect(await main(["render", file, "--chrome", "/no/such/chrome"])).toBe(2);
  expect(errors.join("\n")).toContain("/no/such/chrome");
});
