// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from "vitest";
import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { draftDependencies, elementIds, FILLS } from "./draft.js";
import { sampleBoard } from "./fixtures.js";
import { describeChange, readDependencies } from "./read.js";
import { parseDependenciesBoard } from "./schema.js";

const draft = (lanes?: string): ExScene => JSON.parse(JSON.stringify(draftDependencies(sampleBoard(), lanes ? { lanes } : {})));
const find = (scene: ExScene, id: string): ExElement => {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) throw new Error(`No element ${id}`);
  return el;
};
const remove = (scene: ExScene, ...ids: string[]) => (scene.elements = scene.elements.filter((e) => !ids.includes(e.id)));
const move = (scene: ExScene, taskId: string, dx: number, dy: number) => {
  for (const id of [elementIds.task(taskId), elementIds.taskText(taskId), elementIds.taskTag(taskId), elementIds.taskDot(taskId)])
    for (const e of scene.elements) if (e.id === id) {
      e.x += dx;
      e.y += dy;
    }
};
const lines = (scene: ExScene) => {
  const previous = sampleBoard();
  const result = readDependencies(scene, previous);
  return { ...result, text: (result.changes ?? []).map((c) => describeChange(c, result.board, previous)) };
};
const task = (scene: ExScene, id: string) => readDependencies(scene, sampleBoard()).board.tasks.find((t) => t.id === id);
/** An arrow the person drew, from one card's right side to another's left side, both ends snapped on. */
function drawArrow(scene: ExScene, from: string, to: string, id = "person-arrow") {
  const a = find(scene, elementIds.task(from));
  const b = find(scene, elementIds.task(to));
  scene.elements.push({ ...find(scene, scene.elements.find((e) => e.type === "arrow")!.id), id, customData: undefined, startBinding: { elementId: a.id, focus: 0, gap: 4 }, endBinding: { elementId: b.id, focus: 0, gap: 4 } });
}

describe("readDependencies", () => {
  test("reads an untouched drawing back as no changes and no warnings", () => {
    const r = lines(draft());
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.loop).toBeNull();
    expect(r.board).toEqual(sampleBoard());
  });

  test("reads an untouched drawing drawn by another field back the same way", () => {
    const r = lines(draft("pr"));
    expect(r.changes).toEqual([]);
    expect(r.board).toEqual(sampleBoard());
  });

  test("a new arrow is a new blocker, and says what that blocks", () => {
    const scene = draft();
    drawArrow(scene, "test-photos", "submit");
    const r = lines(scene);
    expect(r.text).toEqual(['"Test photo upload on a phone" now blocks "Submit for review".']);
    expect(r.board.tasks.find((t) => t.id === "test-photos")!.blocks).toEqual(["submit"]);
  });

  test("deleting a drawn arrow removes the blocker, but arrows the draft left off stay", () => {
    const scene = draft();
    remove(scene, elementIds.blocks("try-search", "search-ui"));
    const r = lines(scene);
    expect(r.text).toEqual(['"Try search on ten recipes" no longer blocks "Build the search box".']);
    expect(r.meaning).toContain('Can start now that couldn\'t before: "Build the search box".');
    const blocks = (id: string) => r.board.tasks.find((t) => t.id === id)!.blocks;
    expect(blocks("pick-name")).toEqual(["store-copy"]);
    expect(blocks("store-copy")).toEqual(["screenshots", "submit"]);
  });

  test("dragging a card into another band changes that group field", () => {
    const scene = draft();
    const agents = find(scene, elementIds.lane("agent"));
    const card = find(scene, elementIds.task("test-photos"));
    move(scene, "test-photos", 0, agents.y + 40 - card.y);
    const r = lines(scene);
    expect(r.text).toEqual(['Moved "Test photo upload on a phone" from You to Agents.']);
    expect(r.board.tasks.find((t) => t.id === "test-photos")!.groups).toEqual({ owner: "agent" });
  });

  test("dragging a card into the No band clears the field", () => {
    const scene = draft("pr");
    const none = find(scene, elementIds.lane(":none"));
    const card = find(scene, elementIds.task("search-ui"));
    move(scene, "search-ui", 0, none.y + none.height - 80 - card.y);
    const r = lines(scene);
    expect(r.text).toEqual(['Moved "Build the search box" from Search PR to no PR.']);
    expect(r.board.tasks.find((t) => t.id === "search-ui")!.groups).toEqual({ owner: "agent" });
  });

  test("dragging a card left or right changes nothing, and says so", () => {
    const scene = draft();
    move(scene, "submit", -700, 0);
    const r = lines(scene);
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual(['"Submit for review" was dragged left or right. That doesn\'t change anything: columns come from the arrows. To change when a task can start, change its arrows.']);
  });

  test("a grey fill marks a task done, and another fill on a done task undoes it", () => {
    const scene = draft();
    find(scene, elementIds.task("store-copy")).backgroundColor = "#ced4da";
    find(scene, elementIds.task("pick-name")).backgroundColor = FILLS.blocked;
    const r = lines(scene);
    expect(r.text).toEqual(['Marked "Pick the app\'s name" not started (it was done).', 'Marked "Write the store page" done (it was not started).']);
    expect(r.meaning).toContain('Can start now that couldn\'t before: "Pick the app\'s name", "Take the screenshots".');
  });

  test("a white or black fill marks a task done too", () => {
    const scene = draft();
    find(scene, elementIds.task("store-copy")).backgroundColor = "#ffffff";
    find(scene, elementIds.task("index-recipes")).backgroundColor = "#1e1e1e";
    expect(lines(scene).text).toEqual(['Marked "Index the recipes" done (it was in progress).', 'Marked "Write the store page" done (it was not started).']);
  });

  test("deleting the dot means the task is no longer in progress", () => {
    const scene = draft();
    remove(scene, elementIds.taskDot("index-recipes"));
    expect(lines(scene).text).toEqual(['Marked "Index the recipes" not started (it was in progress).']);
  });

  test("a dot moved or copied onto another card marks that task in progress", () => {
    const scene = draft();
    const dot = find(scene, elementIds.taskDot("index-recipes"));
    const card = find(scene, elementIds.task("store-copy"));
    scene.elements.push({ ...dot, id: "copied-dot", x: card.x + card.width - dot.width / 2, y: card.y - dot.height / 2 });
    expect(lines(scene).text).toEqual(['Marked "Write the store page" in progress (it was not started).']);
  });

  test("dragging a card in progress with its dot keeps it in progress", () => {
    const scene = draft();
    move(scene, "index-recipes", 0, 40);
    expect(lines(scene).changes).toEqual([]);
  });

  test("filling a card in progress grey marks it done", () => {
    const scene = draft();
    find(scene, elementIds.task("index-recipes")).backgroundColor = "#ced4da";
    expect(lines(scene).text).toEqual(['Marked "Index the recipes" done (it was in progress).']);
  });

  test("the dot is never read as a task", () => {
    const scene = draft();
    remove(scene, elementIds.task("index-recipes"), elementIds.taskText("index-recipes"));
    expect(readDependencies(scene, sampleBoard()).board.tasks).toHaveLength(sampleBoard().tasks.length - 1);
  });

  test("a red or green that disagrees with the arrows is reported, not stored", () => {
    const scene = draft();
    find(scene, elementIds.task("store-copy")).backgroundColor = FILLS.blocked;
    find(scene, elementIds.task("submit")).backgroundColor = FILLS.go;
    const r = lines(scene);
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual([
      '"Write the store page" is red, but nothing blocking it is left, so it can start. Red and green come from the arrows, so the colour wasn\'t stored.',
      '"Submit for review" is green, but something blocking it isn\'t done, so it\'s blocked. Red and green come from the arrows, so the colour wasn\'t stored.',
    ]);
  });

  test("a card still in the colour it was drawn is no mismatch, even when other edits unblocked it", () => {
    const scene = draft();
    remove(scene, elementIds.blocks("try-search", "search-ui"));
    expect(lines(scene).warnings).toEqual([]);
  });

  describe("read again before the next draft, against the board file the first read wrote", () => {
    /** Read the drawing, then read it again with the board file that first read wrote. */
    const readTwice = (scene: ExScene, edit: (scene: ExScene) => void) => {
      const first = readDependencies(scene, sampleBoard());
      edit(scene);
      const previous = parseDependenciesBoard(first.board);
      const r = readDependencies(scene, previous);
      return { ...r, text: (r.changes ?? []).map((c) => describeChange(c, r.board, previous)) };
    };

    test("a deleted arrow out of a task the first read marked done is still a removal", () => {
      const scene = draft();
      find(scene, elementIds.task("try-search")).backgroundColor = "#ced4da";
      const r = readTwice(scene, (s) => remove(s, elementIds.blocks("try-search", "search-ui")));
      expect(r.text).toEqual(['"Try search on ten recipes" no longer blocks "Build the search box".']);
      expect(r.board.tasks.find((t) => t.id === "try-search")!.blocks).toBeUndefined();
    });

    test("cards still in the colour and column they were drawn in give no warnings", () => {
      const scene = draft();
      remove(scene, elementIds.blocks("try-search", "search-ui"));
      const r = readTwice(scene, () => {});
      expect(r.changes).toEqual([]);
      expect(r.warnings).toEqual([]);
    });
  });

  test("keeps the board file's lanes field when the drawing was drawn by another", () => {
    const board = sampleBoard();
    delete board.lanes;
    const scene = JSON.parse(JSON.stringify(draftDependencies(board, { lanes: "pr" })));
    const r = readDependencies(scene, board);
    expect(r.changes).toEqual([]);
    expect(r.board.lanes).toBeUndefined();
    expect(readDependencies(draft("pr"), sampleBoard()).board.lanes).toBe("owner");
  });

  test("reads changed words on a card and above it", () => {
    const scene = draft();
    const words = find(scene, elementIds.taskText("submit"));
    words.text = words.originalText = "Submit to the store";
    const tagged = find(scene, elementIds.taskTag("try-search"));
    tagged.text = tagged.originalText = "Your call";
    remove(scene, elementIds.taskTag("search-ui"));
    const r = lines(scene);
    expect(r.text).toEqual([
      'Changed the tag on "Try search on ten recipes" to "Your call" (it was "Decision").',
      'Removed the tag "Search PR" from "Build the search box".',
      'Changed the task "Submit for review" to "Submit to the store".',
    ]);
  });

  test("keeps words above a card that are too long for a tag as a note on that task, so the board file stays valid", () => {
    const scene = draft();
    const tagged = find(scene, elementIds.taskTag("try-search"));
    tagged.text = tagged.originalText = "WAITS ON THE BILLING TEAM AND THE LEGAL REVIEW";
    const r = lines(scene);
    expect(r.text).toEqual([
      'Removed the tag "Decision" from "Try search on ten recipes".',
      'Added the note "WAITS ON THE BILLING TEAM AND THE LEGAL REVIEW" next to "Try search on ten recipes".',
    ]);
    expect(r.warnings).toEqual([expect.stringContaining('The words above "Try search on ten recipes" are longer than a tag\'s 40 characters')]);
    expect(() => parseDependenciesBoard(r.board)).not.toThrow();
  });

  test("keeps a tag's casing when its words are only shown in capitals", () => {
    expect(task(draft(), "try-search")!.tag).toBe("Decision");
  });

  test("a box with words in it is a new task in the band it's in", () => {
    const scene = draft();
    const you = find(scene, elementIds.lane("you"));
    scene.elements.push(
      { ...find(scene, elementIds.task("submit")), id: "Xy12ab", customData: undefined, x: 4000, y: you.y + 30, backgroundColor: FILLS.go, boundElements: [{ type: "text", id: "Xy12ab-t" }] },
      { ...find(scene, elementIds.taskText("submit")), id: "Xy12ab-t", containerId: "Xy12ab", text: "Order stickers", originalText: "Order stickers", x: 4010, y: you.y + 40 },
    );
    const r = lines(scene);
    expect(r.text).toEqual([expect.stringMatching(/^Added the task "Order stickers" for You\.$/)]);
    expect(r.board.tasks.at(-1)).toMatchObject({ id: expect.stringMatching(/^order-stickers-[a-z0-9]{6}$/), text: "Order stickers", groups: { owner: "you" } });
  });

  test("deleting a card removes the task and its arrows", () => {
    const scene = draft();
    remove(scene, elementIds.task("search-ui"), elementIds.taskText("search-ui"), elementIds.taskTag("search-ui"), elementIds.blocks("try-search", "search-ui"), elementIds.blocks("search-ui", "submit"));
    const r = lines(scene);
    expect(r.text).toEqual(['Removed the task "Build the search box", with its arrows.']);
    expect(r.board.tasks.find((t) => t.id === "try-search")!.blocks).toBeUndefined();
  });

  test("loose text next to a card is a note on that task", () => {
    const scene = draft();
    const card = find(scene, elementIds.task("submit"));
    scene.elements.push({ ...find(scene, elementIds.legend("tag")), id: "note1", customData: undefined, locked: false, text: "Friday", originalText: "Friday", x: card.x, y: card.y + card.height + 60 });
    expect(lines(scene).text).toEqual(['Added the note "Friday" next to "Submit for review".']);
  });

  test("refuses arrows that make a loop, naming its tasks", () => {
    const scene = draft();
    drawArrow(scene, "submit", "try-search");
    const r = readDependencies(scene, sampleBoard());
    expect([...r.loop!].sort()).toEqual(["Build the search box", "Submit for review", "Try search on ten recipes"]);
  });

  test("reads a drawing with no board file into a valid board", () => {
    const r = readDependencies(draft(), undefined);
    expect(r.changes).toBeNull();
    const board = parseDependenciesBoard(r.board);
    expect(board.groups?.owner).toEqual([
      { id: "you", label: "You" },
      { id: "agent", label: "Agents" },
    ]);
    expect(board.tasks.find((t) => t.id === "index-recipes")).toMatchObject({ status: "doing", tag: "SEARCH PR" });
    // With nothing to compare with, it says what can start, not what changed.
    expect(r.meaning[0]).toBe('Can start now: "Test photo upload on a phone", "Index the recipes", "Write the store page".');
  });
});

describe("in Excalidraw itself", () => {
  let excalidraw: typeof import("@excalidraw/excalidraw");

  beforeAll(async () => {
    (HTMLCanvasElement.prototype as any).getContext = () => ({
      measureText: (t: string) => ({ width: t.length * 10, actualBoundingBoxAscent: 14, actualBoundingBoxDescent: 4 }),
      font: "",
      filter: "none",
    });
    (globalThis as any).FontFace = class {
      constructor(public family: string) {}
      load() {
        return Promise.resolve(this);
      }
    };
    (document as any).fonts = { add() {}, check: () => true, load: () => Promise.resolve([]), ready: Promise.resolve(), *[Symbol.iterator]() {} };
    excalidraw = await import("@excalidraw/excalidraw");
  });

  test("a drawing saved again by Excalidraw reads back as no changes", () => {
    const scene = draftDependencies(sampleBoard());
    const restored = excalidraw.restoreElements(scene.elements as any, null);
    const saved = JSON.parse(excalidraw.serializeAsJSON(restored, scene.appState as any, {}, "local"));
    const r = readDependencies(saved, sampleBoard());
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
});
