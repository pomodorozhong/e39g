import { readFile, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { main } from "../cli.js";
import { runExcalidraw } from "../excalidraw/cli.js";
import { draftGantt } from "../gantt/draft.js";
import { sampleBoard as sampleGantt } from "../gantt/fixtures.js";
import { draftKanban, elementIds } from "../kanban/draft.js";
import { hasBrowser, sampleDrawing } from "../render/fixtures.js";
import { relevantIssues, type LayoutIssue } from "./check.js";

const canCheck = await hasBrowser();
const slow = { timeout: 90_000 };

let out: string[];
let errors: string[];
beforeEach(() => {
  out = [];
  errors = [];
  vi.spyOn(console, "log").mockImplementation((...a) => void out.push(a.join(" ")));
  vi.spyOn(console, "error").mockImplementation((...a) => void errors.push(a.join(" ")));
});
afterEach(() => vi.restoreAllMocks());

test.skipIf(!canCheck)("finds nothing wrong with a drafted board", slow, async () => {
  const { file } = await sampleDrawing();
  expect(await main(["check", file])).toBe(0);
  expect(out).toEqual(["No layout problems."]);
});

test.skipIf(!canCheck)("lists a card whose words don't fit, and exits with 1", slow, async () => {
  const { file } = await sampleDrawing();
  const scene = JSON.parse(await readFile(file, "utf8"));
  const id = elementIds.card("clean-flat");
  scene.elements.find((e: { id: string }) => e.id === id).height = 12;
  await writeFile(file, JSON.stringify(scene));

  expect(await main(["check", file])).toBe(1);
  expect(out.join("\n")).toMatch(/^Layout problems:\n- Error: .*does not fit/);

  out = [];
  expect(await main(["check", file, "--json"])).toBe(1);
  const { issues } = JSON.parse(out.join("\n")) as { issues: LayoutIssue[] };
  expect(issues.find((i) => i.type === "text_overflow")).toMatchObject({ severity: "error", elementIds: expect.arrayContaining([id]) });
});

test.skipIf(!canCheck)("doesn't mind an arrow between two cards in one column", slow, async () => {
  const { file } = await sampleDrawing();
  const board = {
    template: "kanban" as const,
    title: "Arrows",
    columns: [{ id: "todo", label: "To do" }],
    cards: [{ id: "one", column: "todo", text: "One" }, { id: "two", column: "todo", text: "Two" }],
    links: [{ from: "one", to: "two" }],
  };
  await writeFile(file, JSON.stringify(draftKanban(board)));
  // Excalidraw's CLI does mind; if this stops being true, e39g no longer needs to leave it out.
  expect((await runExcalidraw("check", [file])).stdout).toContain("not_in_frame");
  expect(await main(["check", file])).toBe(0);
  expect(out).toEqual(["No layout problems."]);
});

test("leaves out only arrows, and their labels, that aren't in a frame", () => {
  const scene = { elements: [{ id: "arrow", type: "arrow" }, { id: "label", type: "text", containerId: "arrow" }, { id: "card", type: "rectangle" }, { id: "column", type: "frame" }] };
  const issue = (type: string, ...elementIds: string[]): LayoutIssue => ({ type, severity: "error", elementIds, message: "" });
  const kept = [issue("not_in_frame", "card", "column"), issue("arrow_through_shape", "arrow", "card")];
  expect(relevantIssues([issue("not_in_frame", "arrow", "column"), issue("not_in_frame", "label"), ...kept], scene)).toEqual(kept);
});

test.skipIf(!canCheck)("finds only crossing arrows on a drafted gantt board, not its hour lines or the turns its arrows need", slow, async () => {
  const { file } = await sampleDrawing();
  for (const view of ["bars", "lanes"] as const) {
    await writeFile(file, JSON.stringify(draftGantt(sampleGantt(), { view })));
    out = [];
    expect(await main(["check", file, "--json"])).toBe(0);
    const { issues } = JSON.parse(out.join("\n")) as { issues: LayoutIssue[] };
    expect(issues.filter((i) => i.type !== "arrow_crossing")).toEqual([]);
  }
});

test("still minds lines through words and arrows that turn back on other boards", () => {
  const elements = [{ id: "line", type: "line", customData: { e39g: { kind: "grid" } } }, { id: "arrow", type: "arrow", customData: { e39g: { kind: "blocks" } } }];
  const issues: LayoutIssue[] = [
    { type: "line_through_text", severity: "warning", elementIds: ["line", "words"], message: "" },
    { type: "arrow_detour", severity: "warning", elementIds: ["arrow"], message: "" },
  ];
  expect(relevantIssues(issues, { elements })).toEqual(issues);
  expect(relevantIssues(issues, { elements: [...elements, { id: "t", type: "line", customData: { e39g: { kind: "timeline" } } }] })).toEqual([]);
});

test("tells a failed check apart from a drawing with problems", slow, async () => {
  const { file } = await sampleDrawing();
  expect(await main(["check", file, "--chrome", "/no/such/chrome"])).toBe(2);
  expect(errors.join("\n")).toContain("/no/such/chrome");
  await writeFile(file, "{bad");
  expect(await main(["check", file])).toBe(2);
  expect(errors.join("\n")).toContain("is not valid JSON");
  expect(await main(["check"])).toBe(2);
  expect(out).toEqual([]);
});
