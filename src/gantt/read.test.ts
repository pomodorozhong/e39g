import { describe, expect, test } from "vitest";
import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { buildAxis, xAt } from "./axis.js";
import { DOING_DOT, draftGantt, elementIds, FILLS } from "./draft.js";
import { sampleBoard } from "./fixtures.js";
import { describeChange, readGantt } from "./read.js";
import { schedule } from "./schedule.js";
import { parseGanttBoard, VIEWS, type GanttBoard, type GanttView } from "./schema.js";
import { parseTime } from "./time.js";

const draft = (view: GanttView = "bars", board = sampleBoard()): ExScene => JSON.parse(JSON.stringify(draftGantt(board, { view })));
const find = (scene: ExScene, id: string): ExElement => {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) throw new Error(`No element ${id}`);
  return el;
};
const card = (scene: ExScene, id: string) => find(scene, elementIds.task(id));
const remove = (scene: ExScene, ...ids: string[]) => (scene.elements = scene.elements.filter((e) => !ids.includes(e.id)));
const groupsOf = (e: ExElement) => e.groupIds as string[];
const axis = buildAxis(sampleBoard(), schedule(sampleBoard()));
const x = (time: string) => xAt(axis.knots, parseTime(time)!);
/** Everything that moves when a person drags a task: its group, or its bar alone. */
const parts = (scene: ExScene, id: string) => scene.elements.filter((e) => e.id === elementIds.task(id) || groupsOf(e).includes(elementIds.taskGroup(id)));
const drag = (scene: ExScene, id: string, dx: number, dy = 0) => {
  for (const e of parts(scene, id)) {
    e.x += dx;
    e.y += dy;
  }
};
/** Drag a task so that it starts at a time. */
const dragTo = (scene: ExScene, id: string, time: string) => {
  const el = card(scene, id);
  drag(scene, id, x(time) - (el.type === "diamond" ? el.x + el.width / 2 : el.x));
};
const dragToLane = (scene: ExScene, id: string, lane: string) => {
  const to = find(scene, elementIds.lane(lane));
  drag(scene, id, 0, to.y + to.height / 2 - card(scene, id).y);
};
/** Copy and paste a task, as Excalidraw does: new ids, new group, same customData. */
const copy = (scene: ExScene, id: string, dx: number, dy: number, words?: string) => {
  for (const e of structuredClone(parts(scene, id))) scene.elements.push({ ...e, id: `copy:${e.id}`, groupIds: groupsOf(e).map((g) => `copy:${g}`), x: e.x + dx, y: e.y + dy, boundElements: [], ...(words && e.type === "text" ? { text: words, originalText: words } : {}) });
};
function addBox(scene: ExScene, id: string, words: string, at: { x: number; y: number; width: number; type?: string; fill?: string }) {
  const base = card(scene, "print");
  scene.elements.push({ ...base, id, type: at.type ?? "rectangle", x: at.x, y: at.y, width: at.width, height: 30, customData: undefined, groupIds: [], backgroundColor: at.fill ?? FILLS.go, boundElements: [{ type: "text", id: `${id}-text` }] });
  addText(scene, `${id}-text`, words, at.x, at.y, id);
}
function addText(scene: ExScene, id: string, words: string, atX: number, atY: number, containerId: string | null = null) {
  scene.elements.push({ ...find(scene, elementIds.title), id, x: atX, y: atY, width: 60, height: 20, text: words, originalText: words, containerId, customData: undefined });
}
/** An arrow the person drew, with both ends snapped on. */
const drawArrow = (scene: ExScene, from: string, to: string, id = "person-arrow") =>
  scene.elements.push({ ...find(scene, elementIds.blocks("dough", "bake")), id, customData: undefined, startBinding: { elementId: from, focus: 0, gap: 4 }, endBinding: { elementId: to, focus: 0, gap: 4 } });
const read = (scene: ExScene, previous: GanttBoard = sampleBoard()) => {
  const result = readGantt(scene, previous);
  if (!result.loop) parseGanttBoard(result.board); // Whatever was drawn, the file it gives must be valid.
  return { ...result, text: result.changes!.map((c) => describeChange(c, result.board, previous)), task: (id: string) => result.board.tasks.find((t) => t.id === id)! };
};
const change = (id: string, to: Partial<GanttBoard["tasks"][number]>): GanttBoard => {
  const board = sampleBoard();
  return parseGanttBoard({ ...board, tasks: board.tasks.map((t) => (t.id === id ? { ...t, ...to } : t)) });
};

describe.each(VIEWS)("readGantt, drawn as %s", (view) => {
  test("reads an untouched drawing back as no changes and no warnings", () => {
    const r = read(draft(view));
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.meaning).toEqual([]);
    expect(r.board).toEqual(sampleBoard());
  });

  test("a drawing alone gives the whole board back", () => {
    const { board, changes } = readGantt(draft(view));
    expect(changes).toBeNull();
    const want = sampleBoard();
    if (view === "lanes") want.view = "lanes";
    const byId = (b: GanttBoard) => ({ ...b, tasks: b.tasks.map((t) => ({ ...t, blocks: t.blocks && [...t.blocks].sort() })).sort((p, q) => (p.id < q.id ? -1 : 1)), notes: [...b.notes!].sort((p, q) => (p.text < q.text ? -1 : 1)) });
    expect(byId(parseGanttBoard(JSON.parse(JSON.stringify(board))))).toEqual(byId(want));
  });

  test("dragging a bar later pins it, and says when the plan now finishes", () => {
    const scene = draft(view);
    dragTo(scene, "dough", "2026-12-19T10:00");
    const r = read(scene);
    expect(r.text).toEqual(['"Make the dough" now starts no earlier than Sat 19 Dec 10:00.']);
    expect(r.task("dough").notBefore).toBe("2026-12-19T10:00");
    expect(r.meaning[0]).toMatch(/^The goal, "Open the doors", now finishes .* instead of Sat 19 Dec 10:45\.$/);
    expect(r.warnings).toEqual([]);
    // The drawing is still the old one, so reading it again must change nothing more.
    const again = read(scene, r.board);
    expect(again.changes).toEqual([]);
    expect(again.board).toEqual(r.board);
  });

  test("dragging a chain together pins only its first task", () => {
    const scene = draft(view);
    const by = x("2026-12-19T10:00") - card(scene, "dough").x;
    drag(scene, "dough", by);
    dragTo(scene, "bake", "2026-12-19T11:00");
    const r = read(scene);
    expect(r.task("dough").notBefore).toBe("2026-12-19T10:00");
    expect(r.task("bake").notBefore).toBeUndefined();
  });

  test("dragging a bar earlier than it can start changes nothing, and says so", () => {
    const scene = draft(view);
    drag(scene, "dough", -30);
    const r = read(scene);
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual([expect.stringContaining('"Make the dough" was dragged earlier, but it already starts as soon as')]);
  });

  test("a nudge of a few pixels isn't a drag", () => {
    const scene = draft(view);
    drag(scene, "dough", 4, 3);
    expect(read(scene)).toMatchObject({ changes: [], warnings: [] });
  });

  test("a bar dropped outside its owner's hours says when it really starts", () => {
    const scene = draft(view);
    dragTo(scene, "dough", "2026-12-19T13:00");
    const r = read(scene);
    expect(r.task("dough").notBefore).toBe("2026-12-19T13:00");
    expect(r.warnings).toEqual(['"Make the dough" was dropped at Sat 19 Dec 13:00, but it starts Sat 19 Dec 14:00, when what blocks it is done and its owner is free.']);
  });

  test("deleting a pin, or dragging the task back to now, unpins it", () => {
    const pinned = change("print", { notBefore: "2026-12-18T21:00" });
    const untouched = draft(view, pinned);
    expect(read(untouched, pinned).changes).toEqual([]);
    remove(untouched, elementIds.taskPin("print"));
    expect(read(untouched, pinned).text).toEqual(['"Print the menu" can now start as soon as possible, instead of no earlier than Fri 18 Dec 21:00.']);
    const dragged = draft(view, pinned);
    dragTo(dragged, "print", "2026-12-18T19:00");
    expect(read(dragged, pinned).task("print").notBefore).toBeUndefined();
    const earlier = draft(view, pinned);
    dragTo(earlier, "print", "2026-12-18T20:30");
    expect(read(earlier, pinned).task("print").notBefore).toBe("2026-12-18T20:30");
  });

  test("resizing a bar changes its estimate, whichever end was dragged", () => {
    const scene = draft(view);
    card(scene, "bake").width += axis.pxPerHour / 4;
    const r = read(scene);
    expect(r.text).toEqual(['Changed the estimate of "Bake test loaves" from 4h to 4h15m.']);
    const left = draft(view);
    const dough = card(left, "dough");
    dough.x += axis.pxPerHour / 2;
    dough.width -= axis.pxPerHour / 2;
    const l = read(left);
    expect(l.task("dough")).toMatchObject({ estimate: "30m", notBefore: "2026-12-18T20:15" });
  });

  test("a bar stretched over the night counts only its owner's hours", () => {
    const scene = draft(view);
    const dough = card(scene, "dough");
    dough.width = x("2026-12-19T11:00") - dough.x;
    // 19:45 to 22:00, then 10:00 to 11:00.
    expect(read(scene).task("dough").estimate).toBe("3h15m");
  });

  test("resizing one sitting changes the whole task's estimate, and moving one alone means nothing", () => {
    const scene = draft(view);
    find(scene, elementIds.sitting("shelves", 3)).width += axis.pxPerHour;
    expect(read(scene).task("shelves").estimate).toBe("5h");
    const moved = draft(view);
    find(moved, elementIds.sitting("shelves", 3)).x += 40;
    expect(read(moved)).toMatchObject({ changes: [], warnings: [expect.stringContaining('One sitting of "Paint the shelves"')] });
  });

  test("deleting the first of several sittings keeps the task", () => {
    const scene = draft(view);
    remove(scene, elementIds.task("shelves"));
    const r = read(scene);
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual([expect.stringContaining("Only some of the sittings")]);
    // Without a board file there is nothing to keep it from.
    expect(readGantt(scene).warnings).toEqual([expect.stringContaining('The first sitting of "Paint the shelves" was deleted')]);
  });

  test("resizing a decision doesn't change its estimate or its start", () => {
    const scene = draft(view);
    card(scene, "taste").width += 40;
    expect(read(scene)).toMatchObject({ changes: [], warnings: [expect.stringContaining("the size of a decision or goal isn't its time")] });
  });

  test("dragging a decision pins it", () => {
    const scene = draft(view);
    dragTo(scene, "taste", "2026-12-19T14:00");
    expect(read(scene).task("taste").notBefore).toBe("2026-12-19T14:00");
  });

  test("a grey fill means done, another one not done, and the goal's own black neither", () => {
    const scene = draft(view);
    card(scene, "menu").backgroundColor = "#ced4da";
    card(scene, "permit").backgroundColor = FILLS.go;
    const r = read(scene);
    expect(r.text).toEqual(['Marked "File the permit" not started (it was done).', 'Marked "Write the menu" done (it was not started).']);
    expect(r.task("permit").finished).toBeUndefined();
    expect(r.meaning.join("\n")).toContain('Can start now that couldn\'t before: "File the permit", "Print the menu", "Make the dough".');
    const goal = draft(view);
    card(goal, "open").backgroundColor = FILLS.done;
    expect(read(goal).task("open").status).toBe("done");
    const undone = draft(view, change("open", { status: "done" }));
    card(undone, "open").backgroundColor = "#1e1e1e";
    expect(read(undone, change("open", { status: "done" })).task("open").status).toBeUndefined();
  });

  test("a changed red or green isn't stored", () => {
    const scene = draft(view);
    card(scene, "dough").backgroundColor = FILLS.go;
    expect(read(scene)).toMatchObject({ changes: [], warnings: [expect.stringContaining('"Make the dough" is green, but')] });
  });

  test("deleting an in-progress dot, or copying one onto another bar, changes the status", () => {
    const scene = draft(view);
    const dot = find(scene, elementIds.taskDot("shelves"));
    const bake = card(scene, "bake");
    scene.elements.push({ ...dot, id: "copied-dot", groupIds: [], x: bake.x + bake.width - 7, y: bake.y - 7 });
    remove(scene, elementIds.taskDot("shelves"));
    expect(dot.backgroundColor).toBe(DOING_DOT);
    expect(read(scene).text).toEqual(['Marked "Bake test loaves" in progress (it was not started).', 'Marked "Paint the shelves" not started (it was in progress).']);
  });

  test("a dot stays with its bar when the bar alone is made shorter", () => {
    const scene = draft(view);
    card(scene, "shelves").width -= 60;
    expect(read(scene).task("shelves").status).toBe("doing");
  });

  test("a dot left behind by a shorter bar still counts after both are dragged", () => {
    const scene = draft(view);
    card(scene, "shelves").width -= 60;
    drag(scene, "shelves", 200);
    expect(read(scene).task("shelves").status).toBe("doing");
  });

  test("a done task made green and dragged starts where it was dropped", () => {
    const scene = draft(view);
    card(scene, "permit").backgroundColor = FILLS.go;
    dragTo(scene, "permit", "2026-12-19T12:00");
    const r = read(scene);
    expect(r.task("permit")).toMatchObject({ notBefore: "2026-12-19T12:00" });
    expect(r.task("permit").status).toBeUndefined();
    expect(r.warnings).toEqual([]);
  });

  test("pulling only the left end of a bar further left is a longer estimate, not an earlier start", () => {
    const scene = draft(view);
    const dough = card(scene, "dough");
    dough.x -= axis.pxPerHour / 2;
    dough.width += axis.pxPerHour / 2;
    const r = read(scene);
    expect(r.task("dough")).toMatchObject({ estimate: "1h30m" });
    expect(r.warnings).toEqual([]);
  });

  test("a bar of someone without fixed hours counts every hour it covers", () => {
    const { calendar, ...rest } = sampleBoard();
    const board = parseGanttBoard({ ...rest, calendar: { you: calendar!.you, agent: calendar!.agent } });
    const scene = draft(view, board);
    const { knots } = find(scene, elementIds.timeline).customData!.e39g as { knots: Parameters<typeof xAt>[0] };
    const bake = card(scene, "bake");
    bake.width = xAt(knots, parseTime("2026-12-19T09:45")!) - bake.x;
    expect(read(scene, board).task("bake").estimate).toBe("13h");
  });

  test("on a long plan, a slip of a few pixels isn't a drag", () => {
    const tasks = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, text: `Task ${i}`, groups: { owner: "you" }, estimate: "4h" }));
    const board = parseGanttBoard({ ...sampleBoard(), notes: [], calendar: { you: { every: [["09:00", "17:00"]] } }, tasks });
    const scene = draft(view, board);
    for (const { id } of tasks) drag(scene, id, 5);
    expect(read(scene, board).changes).toEqual([]);
    drag(scene, "t3", 20);
    expect(read(scene, board).changes).toHaveLength(1);
  });

  test("arrows are blockers: new ones, deleted ones, and ones left off", () => {
    const scene = draft(view);
    // Onto the words, and from a later sitting: both belong to their task.
    drawArrow(scene, elementIds.sitting("shelves", 2), elementIds.taskText("print"));
    remove(scene, elementIds.blocks("dough", "bake"));
    const r = read(scene);
    expect(r.text).toEqual(['"Paint the shelves" now blocks "Print the menu".', '"Make the dough" no longer blocks "Bake test loaves".']);
    expect(r.task("menu").blocks).toEqual(["print", "dough", "open"]);
    expect(r.task("permit").blocks).toEqual(["menu"]);
  });

  test("an arrow the person drew can be deleted or moved after it was read", () => {
    const scene = draft(view);
    drawArrow(scene, elementIds.task("shelves"), elementIds.task("print"));
    const first = read(scene);
    find(scene, "person-arrow").startBinding!.elementId = elementIds.task("dough");
    const second = read(scene, first.board);
    expect(second.text).toEqual(['"Make the dough" now blocks "Print the menu".', '"Paint the shelves" no longer blocks "Print the menu".']);
    remove(scene, "person-arrow");
    expect(read(scene, second.board).text).toEqual(['"Make the dough" no longer blocks "Print the menu".']);
  });

  test("an arrow moved off a deleted task onto another one counts", () => {
    const scene = draft(view);
    remove(scene, elementIds.task("dough"));
    find(scene, elementIds.blocks("dough", "bake")).startBinding!.elementId = elementIds.task("print");
    const r = read(scene);
    expect(r.text).toContain('"Print the menu" now blocks "Bake test loaves".');
    expect(r.warnings).toEqual([]);
  });

  test("a loose arrow is left out with a warning", () => {
    const scene = draft(view);
    drawArrow(scene, elementIds.task("dough"), "nothing");
    expect(read(scene)).toMatchObject({ changes: [], warnings: [expect.stringContaining("1 arrow isn't attached")] });
  });

  test("a loop is reported by the tasks' words", () => {
    const scene = draft(view);
    drawArrow(scene, elementIds.task("taste"), elementIds.task("dough"));
    expect(read(scene).loop).toEqual(["Make the dough", "Bake test loaves", "Pick the best loaf"]);
  });

  test("words, title and removed tasks", () => {
    const scene = draft(view);
    Object.assign(find(scene, elementIds.taskText("print")), { text: "Print it", originalText: "Print it" });
    Object.assign(find(scene, elementIds.title), { text: "Bakery", originalText: "Bakery" });
    remove(scene, elementIds.task("bake"));
    const r = read(scene);
    expect(r.text).toEqual(['Renamed the board from "Open the bakery" to "Bakery".', 'Changed the task "Print the menu" to "Print it".', 'Removed the task "Bake test loaves", with its arrows.', 'Moved the note "Runs overnight" away from any task.']);
    // Its arrows went with it.
    expect(r.warnings).toEqual([]);
  });

  test("a task whose words were deleted keeps its old ones", () => {
    const scene = draft(view);
    remove(scene, elementIds.taskText("print"));
    expect(read(scene)).toMatchObject({ changes: [], warnings: [expect.stringContaining('"Print the menu" has no text, so its old text was kept')] });
  });

  test("a copied bar is a new task without the original's data", () => {
    const scene = draft(view);
    copy(scene, "print", 0, 0, "Print the flyers");
    if (view === "bars") scene.elements.push({ ...find(scene, elementIds.taskText("print")), id: "copied-words", text: "Print the flyers", originalText: "Print the flyers" });
    const r = read(scene);
    expect(r.changes).toEqual([{ type: "task-added", task: expect.stringMatching(/^print-the-flyers-/), text: "Print the flyers", estimate: "30m", owner: "agent" }, expect.objectContaining({ type: "not-before-changed", to: "2026-12-18T19:45" })]);
    expect(r.board.tasks.at(-1)!.data).toBeUndefined();
    // It lies on top of the original, which has those hours.
    expect(r.warnings).toEqual([expect.stringContaining("but it starts Fri 18 Dec 20:15")]);
    expect(read(scene, r.board).changes).toEqual([]);
  });

  test("alt-dragging a bar makes the dragged one the copy, and the one left in its place stays the task", () => {
    const scene = draft(view);
    // Excalidraw moves the old elements and leaves the copies, with the arrows on them.
    copy(scene, "print", 0, 0);
    for (const e of scene.elements)
      for (const b of [e.startBinding, e.endBinding]) if (b?.elementId === elementIds.task("print")) b.elementId = `copy:${b.elementId}`;
    dragTo(scene, "print", "2026-12-19T10:00");
    const r = read(scene);
    const added = r.board.tasks.at(-1)!;
    expect(r.changes!.map((c) => [c.type, (c as { task?: string }).task])).toEqual([["task-added", added.id], ["not-before-changed", added.id]]);
    expect(r.task("print")).toEqual(sampleBoard().tasks.find((t) => t.id === "print"));
    expect(read(scene, r.board).changes).toEqual([]);
    // Moving the one that stayed later doesn't swap them.
    const stayed = scene.elements.find((e) => e.id === `copy:${elementIds.task("print")}`)!;
    for (const e of scene.elements) if (e === stayed || (groupsOf(e)[0] && groupsOf(e)[0] === groupsOf(stayed)[0])) e.x += 120;
    expect(read(scene, r.board).changes).toEqual([expect.objectContaining({ type: "not-before-changed", task: "print" })]);
  });

  test("a sketch is ignored, and a deleted time line only costs the times", () => {
    const scene = draft(view);
    scene.elements.push({ ...card(scene, "print"), id: "sketch", customData: undefined, boundElements: [] });
    expect(read(scene)).toMatchObject({ changes: [], warnings: ["1 drawing element was ignored (shapes without text, lines, sketches or images)."] });
    const cut = draft(view);
    remove(cut, elementIds.timeline);
    dragTo(cut, "dough", "2026-12-19T10:00");
    expect(read(cut)).toMatchObject({ changes: [], warnings: [expect.stringContaining("The time line was deleted")] });
  });
});

describe("bars", () => {
  test("a new box takes its estimate from its width and starts where it was drawn", () => {
    const scene = draft();
    addBox(scene, "new-box", "Order flour", { x: x("2026-12-19T10:00"), y: 600, width: 2 * axis.pxPerHour });
    const r = read(scene);
    expect(r.text).toEqual(['Added the task "Order flour", 2h, for no owner.', '"Order flour" now starts no earlier than Sat 19 Dec 10:00.']);
    // Rewording it later keeps its id.
    const id = r.board.tasks.at(-1)!.id;
    Object.assign(find(scene, "new-box-text"), { text: "Order rye", originalText: "Order rye" });
    expect(read(scene, r.board).changes).toEqual([{ type: "task-edited", task: id, from: "Order flour", to: "Order rye" }]);
  });

  test("a copy without words keeps the name it was first read by", () => {
    const scene = draft();
    copy(scene, "print", 300, 0);
    const first = read(scene);
    expect(first.board.tasks.at(-1)!.text).toBe("Copy of Print the menu");
    const words = find(scene, elementIds.taskText("print"));
    words.originalText = words.text = "Print it";
    expect(read(scene, first.board).text).toEqual(['Changed the task "Print the menu" to "Print it".']);
  });

  test("a new diamond is a decision", () => {
    const scene = draft();
    addBox(scene, "d", "Rye or wheat?", { x: 0, y: 600, width: 140, type: "diamond" });
    const r = read(scene);
    expect(r.board.tasks.at(-1)).toMatchObject({ text: "Rye or wheat?", kind: "decision", estimate: "15m" });
    expect(r.warnings).toEqual([expect.stringContaining("is a new decision, so it was given 15m")]);
  });

  test("dragging a bar to another row means nothing, and says so", () => {
    const scene = draft();
    drag(scene, "dough", 0, 92);
    expect(read(scene)).toMatchObject({ changes: [], warnings: [expect.stringContaining("dragged up or down")] });
  });

  test("a note belongs to the row it is in, even far from the bar, and words typed on a bar are a note", () => {
    const scene = draft();
    const bake = card(scene, "bake");
    addText(scene, "loose", "Buy more wood", -80, bake.y + 2);
    const dough = card(scene, "dough");
    addText(scene, "on-bar", "Use rye", dough.x, dough.y, dough.id);
    const r = read(scene);
    expect(r.text).toEqual(['Added the note "Buy more wood" next to "Bake test loaves".', 'Added the note "Use rye" next to "Make the dough".']);
    expect(read(scene, r.board).changes).toEqual([]);
  });

  test("reads the bars drawing of a board whose own view is lanes without changing its view", () => {
    const board: GanttBoard = { ...sampleBoard(), view: "lanes" };
    const r = read(draft("bars", board), board);
    expect(r.changes).toEqual([]);
    expect(r.board).toEqual(board);
  });
});

describe("lanes", () => {
  test("dragging a bar into another lane changes its owner, and into No owner clears it", () => {
    const scene = draft("lanes");
    dragToLane(scene, "print", "you");
    expect(read(scene).text).toEqual(['Moved "Print the menu" from Agents to You.']);
    const board = change("menu", { groups: { room: "shop" } });
    const none = draft("lanes", board);
    dragToLane(none, "dough", ":none");
    const r = read(none, board);
    expect(r.task("dough").groups).toBeUndefined();
    expect(r.task("menu").groups).toEqual({ room: "shop" });
  });

  test("a sideways slip while changing lanes isn't a pin", () => {
    const scene = draft("lanes");
    dragToLane(scene, "dough", "oven");
    drag(scene, "dough", 13);
    expect(read(scene).text).toEqual(['Moved "Make the dough" from You to Oven.']);
  });

  test("a flag dropped in a lane gets that owner, and a bar dropped among the flags keeps its own", () => {
    const scene = draft("lanes");
    dragToLane(scene, "taste", "agent");
    drag(scene, "print", 0, -card(scene, "print").y);
    const r = read(scene);
    expect(r.text).toEqual(['Moved "Pick the best loaf" from You to Agents.']);
    expect(r.task("taste").kind).toBe("decision");
    expect(r.warnings).toEqual([expect.stringContaining("dragged above the lanes")]);
  });

  test("words beside a bar are its note, even with another task just below", () => {
    const scene = draft("lanes");
    const dough = card(scene, "dough");
    addText(scene, "loose", "Use rye", dough.x + dough.width + 30, dough.y + 14);
    expect(read(scene).text).toEqual(['Added the note "Use rye" next to "Make the dough".']);
  });

  test("a new box gets its lane's owner, and one among the flags is a decision", () => {
    const scene = draft("lanes");
    const lane = find(scene, elementIds.lane("agent"));
    addBox(scene, "a", "Order flour", { x: x("2026-12-19T10:00"), y: lane.y + 20, width: 90 });
    addBox(scene, "b", "Rye or wheat?", { x: 0, y: 10, width: 120 });
    const r = read(scene);
    expect(r.board.tasks.find((t) => t.text === "Order flour")).toMatchObject({ groups: { owner: "agent" }, estimate: "1h30m" });
    expect(r.board.tasks.find((t) => t.text === "Rye or wheat?")).toMatchObject({ kind: "decision", estimate: "15m" });
  });
});

test("refuses something that isn't a drawing, and a drawing with nothing to tell its time by", () => {
  expect(() => readGantt({})).toThrow("not an Excalidraw file");
  const scene = draft();
  remove(scene, elementIds.title);
  expect(() => readGantt(scene)).toThrow("no telling what time");
  expect(readGantt(scene, sampleBoard()).board.title).toBe("Open the bakery");
});
