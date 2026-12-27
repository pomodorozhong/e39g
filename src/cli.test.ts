import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { main } from "./cli.js";
import { elementIds } from "./kanban/draft.js";

let dir: string;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "e39g-cli-"));
  out = [];
  err = [];
  vi.spyOn(console, "log").mockImplementation((...a) => void out.push(a.join(" ")));
  vi.spyOn(console, "error").mockImplementation((...a) => void err.push(a.join(" ")));
});
afterEach(() => vi.restoreAllMocks());

test("new, draft and read make the whole loop", async () => {
  const board = join(dir, "week.json");
  const drawing = join(dir, "week.excalidraw");
  expect(await main(["new", "kanban", board, "--title", "Test week"])).toBe(0);
  expect(await main(["draft", board])).toBe(0);

  // Move a card to "Done" the way the editor would save it.
  const scene = JSON.parse(await readFile(drawing, "utf8"));
  const done = scene.elements.find((e: any) => e.id === elementIds.column("done"));
  for (const e of scene.elements)
    if (e.id === elementIds.card("first-card") || e.id === elementIds.cardText("first-card")) {
      e.x += done.x;
      e.frameId = done.id;
    }
  await writeFile(drawing, JSON.stringify(scene));

  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain('Moved "Replace these cards with your own" from To do to Done.');
  const written = JSON.parse(await readFile(board, "utf8"));
  expect(written.cards.find((c: any) => c.id === "first-card").column).toBe("done");

  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain("No changes.");
});

test("draft won't draw over a drawing that may hold edits", async () => {
  const board = join(dir, "b.json");
  await main(["new", "kanban", board]);
  await main(["draft", board]);
  expect(await main(["draft", board])).toBe(2);
  expect(err.join()).toContain("already exists and may hold edits");
  expect(await main(["draft", board, "--force"])).toBe(0);
});

test("read --dry-run --json reports without writing", async () => {
  const board = join(dir, "b.json");
  await main(["new", "kanban", board]);
  await main(["draft", board]);
  const before = await readFile(board, "utf8");
  out = [];
  expect(await main(["read", join(dir, "b.excalidraw"), "--dry-run", "--json"])).toBe(0);
  const report = JSON.parse(out.join("\n"));
  expect(report).toMatchObject({ written: false, changes: [], warnings: [] });
  expect(await readFile(board, "utf8")).toBe(before);
});

test("a bad board file gives a readable error", async () => {
  const board = join(dir, "bad.json");
  await writeFile(board, JSON.stringify({ template: "kanban", title: "x", columns: [{ id: "a", label: "A" }], cards: [{ id: "c", column: "z", text: "t" }] }));
  expect(await main(["draft", board])).toBe(1);
  expect(err.join()).toContain('cards.0.column: no column has the id "z"');
});

test("unknown commands show the help", async () => {
  expect(await main(["fly"])).toBe(2);
  expect(err.join()).toContain("Usage:");
});

test("open explains a bad or busy port instead of crashing", async () => {
  const board = join(dir, "week.json");
  expect(await main(["new", "kanban", board])).toBe(0);
  expect(await main(["draft", board])).toBe(0);
  const drawing = join(dir, "week.excalidraw");
  expect(await main(["open", drawing, "--port", "abc", "--no-browser"])).toBe(2);
  expect(err.join("\n")).toContain('--port must be a whole number from 1 to 65535, not "abc".');

  const busy = createServer();
  await new Promise<void>((ok) => busy.listen(0, "127.0.0.1", ok));
  const port = (busy.address() as AddressInfo).port;
  err = [];
  expect(await main(["open", drawing, "--port", String(port), "--no-browser"])).toBe(2);
  expect(err.join("\n")).toContain(`Port ${port} is already in use.`);
  await new Promise<void>((ok) => busy.close(() => ok()));
});

test("new and draft make a dependencies board, and draft says what can start", async () => {
  const board = join(dir, "plan.json");
  expect(await main(["new", "dependencies", board, "--title", "Test plan"])).toBe(0);
  expect(JSON.parse(await readFile(board, "utf8")).template).toBe("dependencies");
  out = [];
  expect(await main(["draft", board])).toBe(0);
  expect(out.join("\n")).toContain("Can start now: A task the agent is doing");
  const scene = JSON.parse(await readFile(join(dir, "plan.excalidraw"), "utf8"));
  expect(scene.elements.find((e: any) => e.id === "e39g:title").customData.e39g.template).toBe("dependencies");
});

test("draft --lanes picks the bands of a dependencies board, and refuses a field it doesn't have", async () => {
  const board = join(dir, "plan.json");
  await main(["new", "dependencies", board]);
  expect(await main(["draft", board, "--lanes", "pr"])).toBe(2);
  expect(err.join("\n")).toContain('has no group field called "pr". It has: owner.');
  // A name every object has, such as "constructor", is no group field either.
  expect(await main(["draft", board, "--lanes", "constructor"])).toBe(2);
  expect(err.join("\n")).toContain('has no group field called "constructor". It has: owner.');
  expect(await main(["draft", board, "--lanes", "owner"])).toBe(0);
  const kanban = join(dir, "week.json");
  await main(["new", "kanban", kanban]);
  expect(await main(["draft", kanban, "--lanes", "owner"])).toBe(2);
  expect(err.join("\n")).toContain("--lanes is only for dependencies boards.");
});

test("read reads a dependencies drawing back, and leaves the board file alone when the arrows loop", async () => {
  const board = join(dir, "plan.json");
  await main(["new", "dependencies", board]);
  await main(["draft", board]);
  const drawing = join(dir, "plan.excalidraw");
  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain("No changes.");

  // Mark the task in progress done, the way the editor would save a grey fill.
  const scene = JSON.parse(await readFile(drawing, "utf8"));
  scene.elements.find((e: any) => e.id === "e39g:task:build").backgroundColor = "#ced4da";
  // And add an arrow back from the last task to the first unfinished one, which makes a loop.
  const arrow = scene.elements.find((e: any) => e.type === "arrow");
  scene.elements.push({ ...arrow, id: "loop", startBinding: { ...arrow.startBinding, elementId: "e39g:task:ship" }, endBinding: { ...arrow.endBinding, elementId: "e39g:task:review" } });
  await writeFile(drawing, JSON.stringify(scene));
  const before = await readFile(board, "utf8");
  expect(await main(["read", drawing])).toBe(1);
  expect(err.join("\n")).toContain("The arrows now form a loop");
  expect(await readFile(board, "utf8")).toBe(before);

  scene.elements = scene.elements.filter((e: any) => e.id !== "loop");
  await writeFile(drawing, JSON.stringify(scene));
  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain('Marked "A task the agent is doing" done (it was in progress).');
  expect(out.join("\n")).toContain('Can start now that couldn\'t before: "Draw an arrow to add a blocker".');
  expect(JSON.parse(await readFile(board, "utf8")).tasks.find((t: any) => t.id === "build").status).toBe("done");
});

test("new, draft and read make the whole loop for an impact and urgency board", async () => {
  const board = join(dir, "first.json");
  const drawing = join(dir, "first.excalidraw");
  expect(await main(["new", "impact-urgency", board, "--title", "Test"])).toBe(0);
  out = [];
  expect(await main(["draft", board])).toBe(0);
  expect(out.join("\n")).toContain('Above "This week stops here": Replace these tasks with your own, Drag a dot to change its place');

  // Drag the last dot up to the top right, the way the editor would save it.
  const scene = JSON.parse(await readFile(drawing, "utf8"));
  const dot = scene.elements.find((e: any) => e.id === "e39g:task:fourth");
  dot.x += 0.78 * 1020;
  dot.y -= 0.8 * 860;
  await writeFile(drawing, JSON.stringify(scene));
  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain('Moved "Run e39g read to see your changes" from Drop to Do first (impact 18 to 98, urgency 20 to 98).');
  expect(out.join("\n")).toContain('Now below "This week stops here": "Drag a dot to change its place".');
  expect(JSON.parse(await readFile(board, "utf8")).tasks[3]).toMatchObject({ impact: 98, urgency: 98 });
  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain("No changes.");

  // A drawing is never read into another template's board file.
  const kanban = join(dir, "week.json");
  await main(["new", "kanban", kanban]);
  expect(await main(["read", drawing, "--board", kanban])).toBe(2);
  expect(err.join("\n")).toContain("is a kanban board, but");
});

test.each(["kanban", "dependencies", "impact-urgency"])("read still knows a %s drawing when its title was deleted", async (template) => {
  const board = join(dir, "plan.json");
  const drawing = join(dir, "plan.excalidraw");
  await main(["new", template, board, "--title", "Test plan"]);
  await main(["draft", board]);
  const scene = JSON.parse(await readFile(drawing, "utf8"));
  scene.elements = scene.elements.filter((e: any) => e.id !== "e39g:title");
  await writeFile(drawing, JSON.stringify(scene));

  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain("No changes.");
  expect(JSON.parse(await readFile(board, "utf8")).title).toBe("Test plan");

  // With no board file to compare with, too.
  const fresh = join(dir, "fresh.json");
  expect(await main(["read", drawing, "--board", fresh])).toBe(0);
  expect(JSON.parse(await readFile(fresh, "utf8")).template).toBe(template);

  // And another template's board file is still refused, and left alone.
  const other = join(dir, "other.json");
  const otherTemplate = template === "kanban" ? "dependencies" : "kanban";
  await main(["new", otherTemplate, other]);
  const before = await readFile(other, "utf8");
  expect(await main(["read", drawing, "--board", other])).toBe(2);
  expect(err.join("\n")).toContain(`is a ${otherTemplate} board, but ${drawing} is a ${template} drawing.`);
  expect(await readFile(other, "utf8")).toBe(before);
});

test("new and draft make a gantt board, and --view picks how it is drawn", async () => {
  const board = join(dir, "plan.json");
  const viewDrawn = async () => JSON.parse(await readFile(join(dir, "plan.excalidraw"), "utf8")).elements.find((e: any) => e.id === "e39g:title").customData.e39g.view;
  expect(await main(["new", "gantt", board, "--title", "Test plan"])).toBe(0);
  out = [];
  expect(await main(["draft", board])).toBe(0);
  expect(out.join("\n")).toContain("Goal: Run e39g read to see your changes, ");
  expect(await viewDrawn()).toBe("bars");
  expect(await main(["draft", board, "--view", "lanes", "--force"])).toBe(0);
  expect(await viewDrawn()).toBe("lanes");
  expect(await main(["draft", board, "--view", "pie", "--force"])).toBe(2);
  expect(err.join("\n")).toContain('--view must be bars or lanes, not "pie".');
  const kanban = join(dir, "week.json");
  await main(["new", "kanban", kanban]);
  expect(await main(["draft", kanban, "--view", "lanes"])).toBe(2);
  expect(err.join("\n")).toContain("--view is only for gantt boards.");
});

test("read reads a gantt drawing back, and refuses a loop without touching the board file", async () => {
  const board = join(dir, "plan.json");
  const drawing = join(dir, "plan.excalidraw");
  await main(["new", "gantt", board]);
  await main(["draft", board]);
  const before = await readFile(board, "utf8");
  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain("No changes.");
  expect(await readFile(board, "utf8")).toBe(before);

  const scene = JSON.parse(await readFile(drawing, "utf8"));
  scene.elements.find((e: any) => e.id === "e39g:task-text:build").originalText = "Build it";
  await writeFile(drawing, JSON.stringify(scene));
  out = [];
  expect(await main(["read", drawing])).toBe(0);
  expect(out.join("\n")).toContain('- Changed the task "Drag a bar to say when it may start" to "Build it".');
  const after = await readFile(board, "utf8");
  expect(after).toContain('"text": "Build it"');

  const arrow = scene.elements.find((e: any) => e.id === "e39g:blocks:decide:build");
  scene.elements.push({ ...arrow, id: "back", startBinding: { elementId: "e39g:task:ship" }, endBinding: { elementId: "e39g:task:build" } });
  await writeFile(drawing, JSON.stringify(scene));
  expect(await main(["read", drawing])).toBe(1);
  expect(err.join("\n")).toContain("The arrows now form a loop");
  expect(await readFile(board, "utf8")).toBe(after);
});

test("schema prints each template's schema", async () => {
  out = [];
  expect(await main(["schema", "dependencies"])).toBe(0);
  expect(JSON.parse(out.join("\n")).title).toBe("e39g dependencies board");
  out = [];
  expect(await main(["schema", "impact-urgency"])).toBe(0);
  expect(JSON.parse(out.join("\n")).title).toBe("e39g impact-urgency board");
  out = [];
  expect(await main(["schema", "gantt"])).toBe(0);
  expect(JSON.parse(out.join("\n")).title).toBe("e39g gantt board");
  expect(await main(["schema", "nope"])).toBe(2);
});

test("--version prints the version in package.json", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  out = [];
  expect(await main(["--version"])).toBe(0);
  expect(out).toEqual([pkg.version]);
});
