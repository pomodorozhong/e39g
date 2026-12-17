import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { draftKanban } from "./kanban/draft.js";
import type { KanbanBoard } from "./kanban/schema.js";

// Run the CLI through a shell pipe whose reader starts late, the way an agent's
// shell reads `e39g read --json | ...`. (Node's own child-process pipes don't show the problem.)
function runSlowReader(args: string[]): Promise<string> {
  const quoted = args.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(" ");
  return new Promise((done, fail) => {
    execFile("/bin/sh", ["-c", `"${process.execPath}" --import tsx src/bin.ts ${quoted} | (sleep 1; cat)`], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) =>
      err ? fail(err) : done(stdout),
    );
  });
}

test.skipIf(process.platform === "win32")("prints all of a large --json result into a pipe before exiting", { timeout: 30_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "e39g-bin-"));
  const board: KanbanBoard = {
    template: "kanban",
    title: "Big",
    columns: [{ id: "todo", label: "To do" }],
    cards: Array.from({ length: 600 }, (_, i) => ({ id: `card-${i}`, column: "todo", text: `Card number ${i} with a few more words` })),
  };
  const drawing = join(dir, "big.excalidraw");
  await writeFile(drawing, JSON.stringify(draftKanban(board)));
  const output = await runSlowReader(["read", drawing, "--dry-run", "--json"]);
  expect(output.length).toBeGreaterThan(65_536);
  expect(JSON.parse(output).board.cards).toHaveLength(600);
});
