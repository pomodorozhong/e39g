// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from "vitest";
import { rectangle, text, type ExElement, type ExScene } from "../excalidraw/elements.js";
import { draftImpactUrgency, elementIds, LAYOUT, RADIUS, spotOf } from "./draft.js";
import { groupedBoard, sampleBoard } from "./fixtures.js";
import { describeChange, readImpactUrgency } from "./read.js";
import { parseImpactUrgencyBoard, type ImpactUrgencyBoard } from "./schema.js";

const draft = (board = sampleBoard()): ExScene => JSON.parse(JSON.stringify(draftImpactUrgency(board)));
const find = (scene: ExScene, id: string): ExElement => {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) throw new Error(`No element ${id}`);
  return el;
};
const groupOf = (scene: ExScene, id: string) => scene.elements.filter((e) => (e.groupIds as string[]).includes(elementIds.taskGroup(id)));
const reword = (el: ExElement, words: string) => (el.text = el.originalText = words);
/** Drag a task's whole group so its dot's centre sits on these scores. */
const moveTo = (scene: ExScene, id: string, impact: number, urgency: number) => {
  const dot = find(scene, elementIds.task(id));
  const spot = spotOf({ impact, urgency });
  const dx = LAYOUT.x + spot.x - (dot.x + dot.width / 2);
  const dy = LAYOUT.y + spot.y - (dot.y + dot.height / 2);
  for (const e of groupOf(scene, id)) {
    e.x += dx;
    e.y += dy;
  }
};
const loose = (words: string, x: number, y: number) => text(`loose-${words}`, x, y, words, { fontSize: 16 });
const lines = (scene: ExScene, previous: ImpactUrgencyBoard = sampleBoard()) => {
  const result = readImpactUrgency(scene, previous);
  parseImpactUrgencyBoard(result.board);
  return { ...result, text: (result.changes ?? []).map((c) => describeChange(c, result.board, previous)) };
};

describe("readImpactUrgency", () => {
  test("reads an untouched drawing back as no changes and no warnings", () => {
    expect(lines(draft())).toMatchObject({ changes: [], warnings: [], meaning: [], board: sampleBoard() });
  });

  test("dragging a dot changes its scores, and says what that does to the order", () => {
    const scene = draft();
    moveTo(scene, "menu", 90, 80);
    const r = lines(scene);
    expect(r.text).toEqual(['Moved "Plan the spring menu" from Schedule to Do first (impact 64 to 90, urgency 36 to 80).']);
    expect(r.meaning[0]).toMatch(/^The order is now: "Renew the food permit", "Plan the spring menu", "Fix/);
    expect(r.meaning.slice(1)).toEqual(['Now above "This week stops here": "Plan the spring menu".', 'Now below "This week stops here": "Hire a second baker".']);
    // Read again without drawing again: nothing new. Drag it back: the first scores return.
    expect(lines(scene, r.board).changes).toEqual([]);
    moveTo(scene, "menu", 64, 36);
    expect(lines(scene, r.board).board.tasks).toEqual(sampleBoard().tasks);
  });

  test("a move within a zone names only the score that changed", () => {
    const scene = draft();
    moveTo(scene, "sign", 14, 40);
    expect(lines(scene).text).toEqual(['Moved "Repaint the back sign" within Drop (urgency 16 to 40).']);
  });

  test("a dot dragged off the board counts as on its edge, with a warning", () => {
    const scene = draft();
    moveTo(scene, "permit", 95, 120);
    const r = lines(scene);
    expect(r.board.tasks[0]).toMatchObject({ impact: 95, urgency: 100 });
    expect(r.warnings).toEqual(['"Renew the food permit" is outside the board, so it was read as sitting on the nearest edge.']);
  });

  test("resizing a dot by its corner changes its effort to the nearest size, not its scores", () => {
    const scene = draft();
    const dot = find(scene, elementIds.task("oven"));
    dot.width = dot.height = 2 * (RADIUS.day + 9);
    // Its top left corner stayed put, so its centre is 9 lower and further right.
    expect(lines(scene).text).toEqual(['Changed the effort of "Fix the cracked oven door" to weeks (it was about a day).']);
  });

  test.each(["width", "height"] as const)("resizing only a dot's %s doesn't change its scores either", (side) => {
    const scene = draft();
    find(scene, elementIds.task("oven"))[side] += 30;
    expect(lines(scene)).toMatchObject({ text: ['Changed the effort of "Fix the cracked oven door" to weeks (it was about a day).'], warnings: [] });
  });

  test("dragging the stop line moves it, and dragging it within its gap doesn't", () => {
    const scene = draft();
    find(scene, elementIds.stop).y += 10;
    expect(lines(scene).changes).toEqual([]);
    find(scene, elementIds.stop).y = find(scene, elementIds.listNumber("oven")).y + 40;
    const r = lines(scene);
    expect(r.text).toEqual(["Moved the stop line: it now comes after 2 tasks (it was 4)."]);
    expect(r.meaning).toEqual(['Now below "This week stops here": "Chase two late invoices", "Hire a second baker".']);
  });

  test("a stop line past the last task keeps its count", () => {
    const board = { ...sampleBoard(), stop: { after: 20 } };
    expect(lines(draft(board), board).changes).toEqual([]);
  });

  test("the stop line can be deleted, or say something else", () => {
    const scene = draft();
    reword(find(scene, elementIds.stopLabel), "Before the holiday");
    expect(lines(scene).text).toEqual(['Changed the words on the stop line from "This week stops here" to "Before the holiday".']);
    scene.elements = scene.elements.filter((e) => e.id !== elementIds.stop && e.id !== elementIds.stopLabel);
    const r = lines(scene);
    expect(r.text).toEqual(["Removed the stop line."]);
    expect(r.board.stop).toBeUndefined();
  });

  test("words can be edited on a task and at the ends of the axes", () => {
    const scene = draft();
    reword(find(scene, elementIds.taskText("van")), "Lease a van");
    reword(find(scene, elementIds.axisEnd("impact", "high")), "Pays the rent");
    expect(lines(scene).text).toEqual(['Changed the words for high impact from "Keeps the shop open" to "Pays the rent".', 'Changed the task "Compare van leases" to "Lease a van".']);
    reword(find(scene, elementIds.axisEnd("impact", "high")), "far too many words to fit at the end");
    const r = lines(scene);
    expect(r.board.axes).toEqual(sampleBoard().axes);
    expect(r.warnings).toHaveLength(1);
  });

  test("a copied dot is a new task with its own words, and the original keeps its data", () => {
    const scene = draft();
    // Excalidraw gives a copy new element ids and a new group id, and keeps customData.
    const copies = JSON.parse(JSON.stringify(groupOf(scene, "supplier"))) as ExElement[];
    for (const e of copies) Object.assign(e, { id: `copy-${e.id}`, groupIds: ["copied"], x: e.x + 300 });
    reword(copies.find((e) => e.id.includes("task-text"))!, "Find a third supplier");
    scene.elements.push(...copies);
    const r = lines(scene);
    expect(r.text).toEqual(['Added "Find a third supplier" in Do first (impact 72, urgency 53).']);
    const added = r.board.tasks.at(-1)!;
    expect(added.id).toMatch(/^find-a-third-supplier-[a-z0-9]{6}$/);
    expect(added.data).toBeUndefined();
    expect(r.board.tasks.find((t) => t.id === "supplier")!.data).toEqual({ supplier: "mill" });
    expect(lines(scene, r.board).changes).toEqual([]);
  });

  test("alt-dragging a dot leaves the old task in place and adds the dragged one", () => {
    const scene = draft();
    // Excalidraw moves the old elements and puts the copies, with new ids, where they were.
    const copies = JSON.parse(JSON.stringify(groupOf(scene, "supplier"))) as ExElement[];
    for (const e of copies) Object.assign(e, { id: `copy-${e.id}`, groupIds: ["copied"] });
    scene.elements.push(...copies);
    moveTo(scene, "supplier", 80, 80);
    reword(find(scene, elementIds.taskText("supplier")), "Find a third supplier");
    const r = lines(scene);
    expect(r.text).toEqual(['Added "Find a third supplier" in Do first (impact 80, urgency 80).']);
    expect(r.board.tasks.find((t) => t.id === "supplier")).toEqual(sampleBoard().tasks.find((t) => t.id === "supplier"));
    // Moving the old task later doesn't swap the two.
    for (const e of copies) e.y += 86;
    expect(lines(scene, r.board).text).toEqual(['Moved "Sign a second flour supplier" within Schedule (impact 72 to 62).']);
  });

  test("grouping two tasks together keeps each one's words, number and notes", () => {
    const board = { ...sampleBoard(), notes: [{ text: "Closes on Friday", near: "permit" }, { text: "Ask Sam", near: "van" }] };
    for (const nested of [true, false]) {
      const scene = draft(board);
      // Excalidraw adds the new group after the ones an element is in; ungrouping first leaves only the new one.
      for (const e of [...groupOf(scene, "permit"), ...groupOf(scene, "van")]) e.groupIds = nested ? [...(e.groupIds as string[]), "both"] : ["both"];
      expect(lines(scene, board), nested ? "nested" : "flat").toMatchObject({ changes: [], warnings: [], board });
    }
  });

  test("a dot grouped with its copy keeps its own words, and so does the copy", () => {
    for (const copyFirst of [true, false]) {
      const scene = draft();
      const copies = JSON.parse(JSON.stringify(groupOf(scene, "permit"))) as ExElement[];
      for (const e of copies) Object.assign(e, { id: `copy-${e.id}`, groupIds: ["copied"], y: e.y + 172 });
      reword(copies.find((e) => e.id.includes("task-text"))!, "Renew the van permit");
      reword(copies.find((e) => e.id.includes("note"))!, "Closes in May");
      for (const e of [...groupOf(scene, "permit"), ...copies]) e.groupIds = [...(e.groupIds as string[]), "both"];
      scene.elements = copyFirst ? [...copies, ...scene.elements] : [...scene.elements, ...copies];
      const r = lines(scene);
      expect(r.text).toEqual(['Added "Renew the van permit" in Do first (impact 75, urgency 92).', 'Added the note "Closes in May" next to "Renew the van permit".']);
      expect(r.warnings).toEqual([]);
    }
  });

  test("a resize that also moves the dot is read as both, with a warning", () => {
    const scene = draft();
    find(scene, elementIds.task("oven")).width = find(scene, elementIds.task("oven")).height = 2 * RADIUS.weeks;
    moveTo(scene, "oven", 70, 60);
    const r = lines(scene);
    expect(r.changes).toHaveLength(2);
    expect(r.warnings).toEqual(['"Fix the cracked oven door" was resized and also moved. Resizing a dot together with its words shifts it, so check that the new scores are meant.']);
  });

  test("a box drawn with words in it is a new task, whatever its size", () => {
    const scene = draft();
    const box = { ...rectangle("box", LAYOUT.x + 100, LAYOUT.y + 600, 300, 100), boundElements: [{ type: "text" as const, id: "box-t" }] };
    scene.elements.push(box, text("box-t", box.x + 10, box.y + 10, "Buy tape", { containerId: "box" }));
    const r = lines(scene);
    expect(r.text).toEqual(['Added "Buy tape" in Drop (impact 24, urgency 25).']);
    expect(r.board.tasks.at(-1)!.effort).toBeUndefined();
    // An effort written in the board file since then stays: the box can't say it.
    r.board.tasks.at(-1)!.effort = "weeks";
    expect(lines(scene, r.board)).toMatchObject({ changes: [], board: r.board });
  });

  test("deleting a dot removes its task", () => {
    const scene = draft();
    const gone = groupOf(scene, "playlist");
    scene.elements = scene.elements.filter((e) => !gone.includes(e));
    expect(lines(scene).text).toEqual(['Removed "Update the shop playlist".']);
  });

  test("loose text by a task is its note, and a note grouped with a dot goes where the dot goes", () => {
    const scene = draft();
    const van = find(scene, elementIds.task("van"));
    scene.elements.push(loose("Ask Sam", van.x, van.y + 60), loose("For everyone", 0, LAYOUT.y + LAYOUT.height + 300));
    moveTo(scene, "permit", 20, 20);
    const r = lines(scene);
    expect(r.board.notes).toEqual([{ text: "Closes on Friday", near: "permit" }, { text: "Ask Sam", near: "van" }, { text: "For everyone" }]);
    expect(r.text.slice(1)).toEqual(['Added the note "Ask Sam" next to "Compare van leases".', 'Added the note "For everyone".']);
  });

  test("a new colour, a new number and an arrow aren't stored, and it says so", () => {
    const scene = draft();
    find(scene, elementIds.task("sign")).backgroundColor = "#ffc9c9";
    reword(find(scene, elementIds.taskNumber("van")), "1");
    scene.elements.push({ ...find(scene, elementIds.axis("urgency")), id: "arrow", customData: undefined });
    const r = lines(scene);
    expect(r.changes).toEqual([]);
    expect(r.warnings).toHaveLength(3);
    expect(r.warnings.join("\n")).toMatch(/"Repaint the back sign" changed colour[^]*number on "Compare van leases" was changed[^]*1 arrow was ignored/);
  });

  test("reads a drawing with no board file into the same board", () => {
    const r = readImpactUrgency(draft());
    expect(r.changes).toBeNull();
    const byId = (b: ImpactUrgencyBoard) => ({ ...b, tasks: [...b.tasks].sort((a, c) => a.id.localeCompare(c.id)) });
    // Axis words that are e39g's defaults are left out when no board file wrote them down.
    const { axes, ...rest } = sampleBoard();
    expect(byId(r.board)).toEqual(byId({ ...rest, axes: { impact: { high: axes!.impact!.high }, urgency: axes!.urgency } }));
  });
});

describe("with groups", () => {
  const board = groupedBoard();
  const fill = (scene: ExScene, id: string, color: string) => (find(scene, elementIds.task(id)).backgroundColor = color);

  test("reads an untouched drawing back as no changes, with or without its board file", () => {
    expect(lines(draft(board), board)).toMatchObject({ changes: [], warnings: [], board });
    const alone = readImpactUrgency(draft(board)).board;
    expect(alone.groups).toEqual([{ id: "shop", label: "Shop", color: "blue" }, { id: "sales", label: "Sales", color: "green" }]);
    expect(Object.fromEntries(alone.tasks.map((t) => [t.id, t.group]))).toEqual(Object.fromEntries(board.tasks.map((t) => [t.id, t.group])));
  });

  test("filling a dot with any shade of a group's colour changes its group, and grey takes it out", () => {
    const scene = draft(board);
    fill(scene, "permit", "#2f9e44");
    fill(scene, "hire", "#a5d8ff");
    fill(scene, "menu", "#ced4da");
    const r = lines(scene, board);
    expect(r.text).toEqual([
      'Changed the group of "Renew the food permit" to "Sales" (it was "Shop").',
      'Changed the group of "Hire a second baker" to "Shop" (it was in none).',
      'Took "Plan the spring menu" out of the group "Sales".',
    ]);
    expect(r.warnings).toEqual([]);
    // Read again without drawing again: nothing new.
    expect(lines(scene, r.board).changes).toEqual([]);
  });

  test("a colour no group has, or no fill, keeps the group, with a warning", () => {
    const scene = draft(board);
    fill(scene, "permit", "#ffc9c9");
    fill(scene, "menu", "transparent");
    const r = lines(scene, board);
    expect(r.changes).toEqual([]);
    expect(r.warnings).toEqual([`"Renew the food permit", "Plan the spring menu" have colours that no group on this board uses, so the colour wasn't stored.`]);
  });

  test("a copied dot keeps its group, a filled box joins one, and a see-through box is in none until the board file says", () => {
    const scene = draft(board);
    scene.elements.push(...groupOf(scene, "sign").map((e) => ({ ...e, id: `${e.id}-copy`, x: e.x + 200, groupIds: ["copy"] })));
    const box = (id: string, x: number, words: string, backgroundColor: string) => [
      { ...rectangle(id, x, LAYOUT.y + 620, 120, 60), backgroundColor, boundElements: [{ type: "text" as const, id: `${id}-t` }] },
      { ...text(`${id}-t`, x, LAYOUT.y + 620, words, { fontSize: 16 }), containerId: id },
    ];
    scene.elements.push(...box("green", 300, "Green box", "#b2f2bb"), ...box("clear", 800, "Clear box", "transparent"));
    const r = lines(scene, board);
    const group = (b: ImpactUrgencyBoard, words: string) => b.tasks.filter((t) => t.text === words).map((t) => t.group);
    expect(group(r.board, "Repaint the back sign")).toEqual(["shop", "shop"]);
    expect(group(r.board, "Green box")).toEqual(["sales"]);
    expect(group(r.board, "Clear box")).toEqual([undefined]);
    expect(r.warnings).toEqual([]);
    expect(r.text.find((t) => t.includes("Green box"))).toContain('group "Sales"');
    const known = { ...r.board, tasks: r.board.tasks.map((t) => (t.text === "Clear box" ? { ...t, group: "shop" } : t)) };
    expect(lines(scene, known).changes).toEqual([]);
  });

  test("a fill means what the drawing's key says, even when the board file's colours changed since", () => {
    const scene = draft(board);
    fill(scene, "menu", "#a5d8ff");
    // The new first group now takes blue, which the drawing's key still shows as Shop.
    const changed = { ...board, groups: [{ id: "new", label: "New" }, ...board.groups!] };
    const r = lines(scene, changed);
    expect(r.text).toEqual(['Changed the group of "Plan the spring menu" to "Shop" (it was "Sales").']);
    expect(r.warnings).toEqual([]);
  });

  test("a group whose id changed in the board file keeps its tasks", () => {
    const renamed = {
      ...board,
      groups: board.groups!.map((g) => (g.id === "shop" ? { ...g, id: "store" } : g)),
      tasks: board.tasks.map((t) => (t.group === "shop" ? { ...t, group: "store" } : t)),
    };
    expect(lines(draft(board), renamed)).toMatchObject({ changes: [], warnings: [], board: renamed });
  });

  test.each(["#ffc9c9", "transparent"])("after a read changed a dot's group, filling it with %s keeps the new group", (color) => {
    const scene = draft(board);
    fill(scene, "permit", "#2f9e44");
    const { board: read } = lines(scene, board);
    fill(scene, "permit", color);
    const r = lines(scene, read);
    expect(r.changes).toEqual([]);
    expect(r.board.tasks[0].group).toBe("sales");
    expect(r.warnings).toHaveLength(1);
  });

  test("a coloured dot pasted into a drawing without groups doesn't clear the other tasks' groups", () => {
    const scene = draft();
    scene.elements.push(...groupOf(draft(board), "sign").map((e) => ({ ...e, id: `${e.id}-pasted`, x: e.x + 200, groupIds: ["pasted"] })));
    expect(lines(scene, board).changes!.map((c) => c.type)).toEqual(["task-added"]);
  });

  test("a drawing made before the board file got groups leaves them alone", () => {
    expect(lines(draft(), board)).toMatchObject({ changes: [], warnings: [], board });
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
    const scene = draftImpactUrgency(sampleBoard());
    const restored = excalidraw.restoreElements(scene.elements as any, null);
    const saved = JSON.parse(excalidraw.serializeAsJSON(restored, scene.appState as any, {}, "local"));
    expect(saved.elements).toHaveLength(scene.elements.length);
    expect(readImpactUrgency(saved, sampleBoard())).toMatchObject({ changes: [], warnings: [] });
  });
});
