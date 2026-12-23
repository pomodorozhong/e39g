import { resolve } from "node:path";
import { ExcalidrawCliError, runExcalidraw } from "../excalidraw/cli.js";

export type RenderFormat = "png" | "svg";

/**
 * Draw a picture of an Excalidraw file with Excalidraw's own CLI. Resolves with what it
 * warns about, such as a picture made smaller to stay within the size limit for PNGs.
 */
export async function renderToFile(options: {
  file: string;
  out: string;
  format: RenderFormat;
  scale?: number;
  theme?: "light" | "dark";
  /** The browser to draw with; found in the usual places when left out. */
  chrome?: string;
}): Promise<string | undefined> {
  // Full paths, so a file name can't be taken for an option or for "-", which means stdout.
  const args = [resolve(options.file), "--out", resolve(options.out), "--format", options.format, "--scale", String(options.scale ?? 2), "--theme", options.theme ?? "light"];
  const { code, stderr } = await runExcalidraw("render", args, { browser: options.chrome });
  if (code !== 0) throw new ExcalidrawCliError(`Couldn't draw the picture: ${stderr || `Excalidraw's CLI stopped with exit code ${code}.`}`);
  return stderr || undefined;
}
