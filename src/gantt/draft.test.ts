// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from "vitest";
import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { buildAxis, minuteAt, xAt } from "./axis.js";
import { describeBoard, DOING_DOT, draftGantt, elementIds, FILLS, NO_OWNER, PIN } from "./draft.js";
import { sampleBoard } from "./fixtures.js";
import { schedule } from "./schedule.js";
import { parseGanttBoard, VIEWS, type GanttBoard } from "./schema.js";
import { parseTime } from "./time.js";

const find = (scene: ExScene, id: string): ExElement => {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) throw new Error(`No element ${id}`);
  return el;
};
const has = (scene: ExScene, id: string) => scene.elements.some((e) => e.id === id);
const withTask = (id: string, change: Partial<GanttBoard["tasks"][number]>) => {
  const board = sampleBoard();
  return { ...board, tasks: board.tasks.map((t) => (t.id === id ? { ...t, ...change } : t)) };
};
const at = (time: string) => parseTime(time)!;

describe("the time line", () => {
  const board = sampleBoard();
  const axis = buildAxis(board, schedule(board));

  test("gives the same time back from its place", () => {
    for (const m of [at("2026-12-18T16:00"), at("2026-12-18T19:40"), at("2026-12-19T06:00"), at("2026-12-19T15:00"), at("2027-01-04T09:00")]) expect(minuteAt(axis.knots, xAt(axis.knots, m))).toBeCloseTo(m, 6);
  });

  test("draws hours in which nothing happens narrower, and gives every other hour the same room", () => {
    const hour = (time: string) => xAt(axis.knots, at(time) + 60) - xAt(axis.knots, at(time));
    expect(hour("2026-12-18T19:00")).toBeCloseTo(axis.pxPerHour);
    // The loaves are still in the oven just after midnight.
    expect(hour("2026-12-19T00:00")).toBeCloseTo(axis.pxPerHour);
    expect(hour("2026-12-19T06:00")).toBeLessThan(axis.pxPerHour / 4);
  });

  test("keeps every hour the same when everyone works any hour", () => {
    const { calendar: _, ...any } = board;
    expect(buildAxis(any, schedule(any)).quiet).toEqual([]);
  });

  test("a task finished long ago doesn't stretch it", () => {
    const old = withTask("permit", { finished: "2026-06-01T10:00" });
    expect(buildAxis(old, schedule(old)).knots[0][0]).toBeGreaterThanOrEqual(at("2026-12-16T23:00"));
    expect(find(draftGantt(old), elementIds.task("permit")).x).toBeGreaterThanOrEqual(0);
  });
});

describe.each(VIEWS)("draftGantt, %s", (view) => {
  const scene = draftGantt(sampleBoard(), { view });
  const card = (id: string) => find(scene, elementIds.task(id));

  test("gives the same file every time", () => {
    expect(JSON.stringify(draftGantt(sampleBoard(), { view }))).toBe(JSON.stringify(scene));
  });

  test("draws a bar from a task's start to its end", () => {
    const hour = buildAxis(sampleBoard(), schedule(sampleBoard())).pxPerHour;
    expect(card("bake").width).toBeCloseTo(4 * hour);
    expect(card("dough").x + card("dough").width).toBeCloseTo(card("bake").x);
  });

  test("draws every sitting of a split task, in one group", () => {
    const [second, third] = [2, 3].map((n) => find(scene, elementIds.sitting("shelves", n)));
    expect(second.x).toBeGreaterThan(card("shelves").x);
    expect(third.x).toBeGreaterThan(second.x);
    expect(has(scene, elementIds.sitting("shelves", 4))).toBe(false);
    expect(second.groupIds).toEqual(card("shelves").groupIds);
    expect(second.groupIds).toEqual([elementIds.taskGroup("shelves")]);
  });

  test("colours tasks by readiness, and the goal black", () => {
    expect(card("permit").backgroundColor).toBe(FILLS.done);
    expect(card("menu").backgroundColor).toBe(FILLS.go);
    expect(card("taste").backgroundColor).toBe(FILLS.blocked);
    expect(card("open").backgroundColor).toBe("#1e1e1e");
    expect(find(draftGantt(withTask("open", { status: "done" }), { view }), elementIds.task("open")).backgroundColor).toBe(FILLS.done);
  });

  test("marks a task in progress and a pinned one on the corners of its bar", () => {
    const pinned = draftGantt(withTask("print", { notBefore: "2026-12-18T21:00" }), { view });
    const bar = find(pinned, elementIds.task("print"));
    const pin = find(pinned, elementIds.taskPin("print"));
    expect(pin.backgroundColor).toBe(PIN);
    expect([pin.x + pin.width / 2, pin.y + pin.height / 2]).toEqual([bar.x, bar.y]);
    expect(pin.groupIds).toEqual(bar.groupIds);
    const dot = find(scene, elementIds.taskDot("shelves"));
    expect(dot.backgroundColor).toBe(DOING_DOT);
    expect([dot.x + dot.width / 2, dot.y + dot.height / 2]).toEqual([card("shelves").x + card("shelves").width, card("shelves").y]);
    expect(has(scene, elementIds.taskPin("print"))).toBe(false);
  });

  test("arrows leave a task's last sitting, enter the next from the left, and pass through no task", () => {
    const split = draftGantt(withTask("dough", { estimate: "3h", split: true }), { view });
    for (const s of [scene, split]) {
      const bars = s.elements.filter((e) => ["task", "sitting"].includes((e.customData?.e39g as { kind: string })?.kind));
      for (const a of s.elements.filter((e) => e.type === "arrow")) {
        const to = find(s, a.endBinding!.elementId);
        const points = a.points!.map(([x, y]) => [a.x + x, a.y + y]);
        const [end, before] = [points.at(-1)!, points.at(-2)!];
        expect(end[0]).toBeCloseTo(to.x - 4);
        expect(before[0]).toBeLessThan(end[0]);
        for (const [i, [x1, y1]] of points.slice(1).entries())
          for (const b of bars) {
            const [x0, y0] = points[i];
            const inside = Math.max(x0, x1) > b.x && Math.min(x0, x1) < b.x + b.width && Math.max(y0, y1) > b.y && Math.min(y0, y1) < b.y + b.height;
            expect(inside, `${a.id} through ${b.id}`).toBe(false);
          }
      }
    }
    expect(find(split, elementIds.blocks("dough", "bake")).startBinding!.elementId).toBe(elementIds.sitting("dough", 2));
  });

  test("leaves off arrows out of done tasks and implied ones", () => {
    expect(has(scene, elementIds.blocks("menu", "print"))).toBe(true);
    expect(has(scene, elementIds.blocks("permit", "menu"))).toBe(false);
    expect(has(scene, elementIds.blocks("menu", "open"))).toBe(false);
  });

  test("notes the arrows it leaves off on their task, so they can be read back", () => {
    const drawn = (id: string) => (card(id).customData!.e39g as { drawn: { blocks?: string[]; leftOff?: string[] } }).drawn;
    expect(drawn("menu")).toMatchObject({ blocks: ["print", "dough"], leftOff: ["open"] });
    expect(drawn("permit").leftOff).toEqual(["menu"]);
    expect(drawn("dough").leftOff).toBeUndefined();
  });

  test("refuses a plan of more than a year, naming the task", () => {
    expect(() => draftGantt(withTask("print", { notBefore: "2062-12-19T10:00" }), { view })).toThrow('"Print the menu" would end Tue 19 Dec 2062, more than a year after');
  });

  test("draws a crowded board in time", () => {
    const owners = ["you", "agent", "oven"];
    const board = sampleBoard();
    const tasks = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, text: `Task number ${i}`, groups: { owner: owners[i % 3] }, estimate: ["1h", "2h", "45m"][i % 3], blocks: [i % 5 < 4 && i < 58 ? `t${i + 1}` : "goal"] }));
    const crowded = draftGantt(parseGanttBoard({ ...board, notes: [], tasks: [...tasks.slice(0, 59), { id: "goal", text: "Goal", kind: "goal", estimate: "15m" }] }), { view });
    expect(crowded.elements.filter((e) => e.type === "arrow")).toHaveLength(59);
  });

  test("draws a board with no tasks", () => {
    const empty = draftGantt(parseGanttBoard({ template: "gantt", title: "Empty", now: "2026-12-18T19:00" }), { view });
    expect(find(empty, elementIds.title).text).toBe("Empty");
  });
});

describe("the two views", () => {
  const board = sampleBoard();
  test("bars: one row per task in file order, with diamonds for decisions and goals", () => {
    const scene = draftGantt(board);
    const ys = board.tasks.map((t) => find(scene, elementIds.task(t.id)).y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(board.tasks.filter((t) => find(scene, elementIds.task(t.id)).type === "diamond").map((t) => t.id)).toEqual(["taste", "open"]);
    expect(find(scene, elementIds.grid("ends:bake")).text).toBe("Sat 00:45");
    expect(find(scene, elementIds.grid("who:bake")).text).toBe("Oven");
  });

  test("lanes: each task inside its owner's lane, and flags above them all", () => {
    const scene = draftGantt(board, { view: "lanes" });
    for (const t of board.tasks) {
      const bar = find(scene, elementIds.task(t.id));
      const lane = find(scene, elementIds.lane(t.kind ? "you" : t.groups!.owner));
      if (t.kind) expect(bar.y + bar.height).toBeLessThan(lane.y);
      else {
        expect(bar.y).toBeGreaterThan(lane.y);
        expect(bar.y + bar.height).toBeLessThan(lane.y + lane.height);
      }
    }
  });

  test("lanes: a blocker in the same lane has a thin grey arrow, a handover a dark one", () => {
    const scene = draftGantt(board, { view: "lanes" });
    expect(find(scene, elementIds.blocks("menu", "dough"))).toMatchObject({ strokeColor: "#868e96", strokeWidth: 1 });
    expect(find(scene, elementIds.blocks("menu", "print"))).toMatchObject({ strokeColor: "#1e1e1e", strokeWidth: 2 });
  });

  test("lanes: no task's bars or words cover another's", () => {
    const scene = draftGantt(board, { view: "lanes" });
    const taskOf = (e: ExElement) => {
      const d = e.customData?.e39g as { kind: string; id?: string; task?: string } | undefined;
      return d && ["task", "sitting", "task-text"].includes(d.kind) ? (d.kind === "task" ? d.id : d.task) : undefined;
    };
    const parts = scene.elements.filter((e) => taskOf(e));
    for (const a of parts)
      for (const b of parts)
        if (taskOf(a) !== taskOf(b)) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${a.id} over ${b.id}`).toBe(false);
  });

  test("lanes: tasks nobody owns get a lane of their own, only when there are some", () => {
    expect(has(draftGantt(board, { view: "lanes" }), elementIds.lane(NO_OWNER))).toBe(false);
    expect(has(draftGantt(withTask("print", { groups: undefined }), { view: "lanes" }), elementIds.lane(NO_OWNER))).toBe(true);
  });

  test("the board's own view is used unless another is asked for", () => {
    const viewOf = (scene: ExScene) => (find(scene, elementIds.title).customData!.e39g as { view: string }).view;
    expect(viewOf(draftGantt(board))).toBe("bars");
    expect(viewOf(draftGantt({ ...board, view: "lanes" }))).toBe("lanes");
    expect(viewOf(draftGantt({ ...board, view: "lanes" }, { view: "bars" }))).toBe("bars");
  });
});

test("describeBoard says when the plan finishes, what can start, what had to be split, and arrows left off", () => {
  expect(describeBoard(withTask("dough", { estimate: "5h" }))).toEqual([
    "Goal: Open the doors, Sun 20 Dec 10:45",
    "Can start now: Write the menu; Paint the shelves",
    'Split into 3 sittings, because no stretch of its owner\'s hours holds all 5h: "Make the dough"',
    'Implied, so not drawn: "Write the menu" blocks "Open the doors" already follows from other arrows.',
  ]);
});

describe("in Excalidraw", () => {
  let excalidraw: typeof import("@excalidraw/excalidraw");
  beforeAll(async () => {
    // Just enough of a browser for Excalidraw's loader to run in jsdom.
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

  test.each(VIEWS)("loads a drafted board drawn as %s, keeping e39g's data and every arrow point", (view) => {
    const scene = draftGantt(sampleBoard(), { view });
    const restored = excalidraw.restoreElements(scene.elements as any, null) as any[];
    expect(restored).toHaveLength(scene.elements.length);
    for (const el of scene.elements) {
      const r = restored.find((x) => x.id === el.id);
      expect(r.customData ?? null).toEqual(el.customData ?? null);
      if (el.type === "arrow") {
        expect(r.points).toEqual(el.points);
        expect(r.startBinding.elementId).toBe(el.startBinding!.elementId);
        expect(r.endBinding.elementId).toBe(el.endBinding!.elementId);
      }
    }
  });
});
