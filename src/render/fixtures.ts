import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { draftKanban } from "../kanban/draft.js";
import { sampleBoard } from "../kanban/fixtures.js";
import { renderToFile } from "./render.js";

/**
 * Whether tests that draw in a real browser can run. Without a browser they are skipped,
 * except in CI, which has one, so there a missing browser is a failure.
 */
export async function hasBrowser(): Promise<boolean> {
  if (process.env.CI) return true;
  const { dir, file } = await sampleDrawing();
  try {
    await renderToFile({ file, out: join(dir, "probe.png"), format: "png", scale: 1 });
    return true;
  } catch (err) {
    if (err instanceof Error && /browser found/.test(err.message)) return false;
    throw err;
  }
}

/** The sample kanban board's drawing, in a temp folder of its own. */
export async function sampleDrawing(): Promise<{ dir: string; file: string }> {
  const dir = await mkdtemp(join(tmpdir(), "e39g-render-"));
  const file = join(dir, "board.excalidraw");
  await writeFile(file, JSON.stringify(draftKanban(sampleBoard())));
  return { dir, file };
}
