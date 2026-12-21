// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from "vitest";
import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { DOING_DOT, describeBoard, draftDependencies, elementIds, FILLS, NO_LANE, orderTurns } from "./draft.js";
import { sampleBoard } from "./fixtures.js";
import { parseDependenciesBoard } from "./schema.js";

const find = (scene: ExScene, id: string): ExElement => {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) throw new Error(`No element ${id}`);
  return el;
};
const indexOf = (scene: ExScene, id: string) => scene.elements.findIndex((e) => e.id === id);

/** Fails if two arrows have runs at one height that overlap, and says whether any two ran that close at all. */
const expectNoRunsAlong = (scene: ExScene) => {
  const runs = scene.elements
    .filter((e) => e.type === "arrow")
    .flatMap((a) =>
      a.points!.slice(1).flatMap(([x1, y1], i) => {
        const [x0, y0] = a.points![i]!;
        return y0 === y1 ? [{ id: a.id, y: a.y + y0, x0: a.x + Math.min(x0, x1), x1: a.x + Math.max(x0, x1) }] : [];
      }),
    );
  expect(runs.some((r) => runs.some((q) => q.id !== r.id && Math.abs(q.y - r.y) < 4)), "no two runs at one height").toBe(true);
  for (const r of runs) for (const q of runs) if (q.id !== r.id && Math.abs(q.y - r.y) < 4) expect(r.x1 < q.x0 || q.x1 < r.x0, `${r.id} along ${q.id}`).toBe(true);
};

describe("draftDependencies", () => {
  const scene = draftDependencies(sampleBoard());

  test("gives the same file every time", () => {
    expect(JSON.stringify(draftDependencies(sampleBoard()))).toBe(JSON.stringify(scene));
  });

  test("puts each task in the column for how many unfinished tasks wait in front of it", () => {
    const x = (id: string) => find(scene, elementIds.task(id)).x;
    expect(x("pick-name")).toBeLessThan(x("store-copy"));
    expect(x("store-copy")).toBe(x("index-recipes"));
    expect(x("screenshots")).toBe(x("try-search"));
    expect(x("search-ui")).toBeGreaterThan(x("try-search"));
    expect(x("submit")).toBeGreaterThan(x("search-ui"));
    expect(find(scene, elementIds.column(1)).text).toBe("Can start now");
    expect(find(scene, elementIds.column(3)).text).toBe("Waits on 2 in a row");
    expect(find(scene, elementIds.column(1)).locked).toBe(true);
  });

  test("colours tasks by readiness and fades done ones", () => {
    expect(find(scene, elementIds.task("pick-name")).backgroundColor).toBe(FILLS.done);
    expect(find(scene, elementIds.task("pick-name")).opacity).toBe(60);
    expect(find(scene, elementIds.task("store-copy")).backgroundColor).toBe(FILLS.go);
    expect(find(scene, elementIds.task("submit")).backgroundColor).toBe(FILLS.blocked);
  });

  test("puts a dot on the top-right corner of a task in progress, grouped with its card", () => {
    const card = find(scene, elementIds.task("index-recipes"));
    const dot = find(scene, elementIds.taskDot("index-recipes"));
    const words = find(scene, elementIds.taskText("index-recipes"));
    expect(dot.type).toBe("ellipse");
    expect(dot.backgroundColor).toBe(DOING_DOT);
    expect(dot.x + dot.width / 2).toBe(card.x + card.width);
    expect(dot.y + dot.height / 2).toBe(card.y);
    expect(card.backgroundColor).toBe(FILLS.go);
    // Drawn after the card and its words, so it sits on top of the corner.
    expect(indexOf(scene, dot.id)).toBeGreaterThan(indexOf(scene, words.id));
    // One group, so dragging the card takes the dot along.
    for (const el of [card, words, dot]) expect(el.groupIds).toEqual([elementIds.taskGroup("index-recipes")]);
    expect(scene.elements.filter((e) => e.id.startsWith("e39g:task-dot:"))).toHaveLength(1);
  });

  test("draws a task's tag in small caps above its card, wide enough not to clip", () => {
    const tagged = find(scene, elementIds.taskTag("try-search"));
    const card = find(scene, elementIds.task("try-search"));
    expect(tagged.text).toBe("DECISION");
    expect(tagged.y + tagged.height).toBeLessThanOrEqual(card.y);
    expect(tagged.width).toBeGreaterThanOrEqual(card.width);
    expect(tagged.customData).toEqual({ e39g: { kind: "task-tag", task: "try-search" } });
    // One group with its card, so dragging the card takes the tag along.
    for (const el of [tagged, card, find(scene, elementIds.taskText("try-search"))]) expect(el.groupIds).toEqual([elementIds.taskGroup("try-search")]);
    expect(scene.elements.some((e) => e.id === elementIds.taskTag("submit"))).toBe(false);
  });

  test("keeps the task's groups and data on its card, and how it was drawn", () => {
    expect(find(scene, elementIds.task("screenshots")).customData).toEqual({
      e39g: { kind: "task", id: "screenshots", groups: { owner: "agent", pr: "store" }, data: { device: "phone" }, drawn: { column: 2, readiness: "blocked", blocks: ["submit"] } },
    });
    // Arrows left off aren't listed: "Write the store page" blocks "Submit for review" only through "Take the screenshots".
    expect((find(scene, elementIds.task("store-copy")).customData as any).e39g.drawn).toEqual({ column: 1, readiness: "go", blocks: ["screenshots"] });
    expect((find(scene, elementIds.task("pick-name")).customData as any).e39g.drawn).toEqual({ column: 0, readiness: "done" });
  });

  test("draws one band per value of the lanes field, and remembers which field", () => {
    const you = find(scene, elementIds.lane("you"));
    const agents = find(scene, elementIds.lane("agent"));
    expect(you.locked && agents.locked).toBe(true);
    expect(you.customData).toEqual({ e39g: { kind: "lane", field: "owner", id: "you" } });
    const inside = (lane: ExElement, id: string) => {
      const c = find(scene, elementIds.task(id));
      return c.y >= lane.y && c.y + c.height <= lane.y + lane.height;
    };
    expect(inside(you, "try-search")).toBe(true);
    expect(inside(agents, "search-ui")).toBe(true);
    expect(find(scene, elementIds.title).customData).toEqual({ e39g: { kind: "title", template: "dependencies", lanes: "owner" } });
  });

  test("draws by another group field when asked, with a last band for tasks without a value", () => {
    const byPr = draftDependencies(sampleBoard(), { lanes: "pr" });
    expect(find(byPr, elementIds.laneLabel(NO_LANE)).text).toBe("No PR");
    const none = find(byPr, elementIds.lane(NO_LANE));
    expect(none.customData).toEqual({ e39g: { kind: "lane", field: "pr", id: null } });
    const submit = find(byPr, elementIds.task("submit"));
    expect(submit.y).toBeGreaterThanOrEqual(none.y);
  });

  test("refuses to draw bands by a group field the board doesn't have", () => {
    expect(() => draftDependencies(sampleBoard(), { lanes: "size" })).toThrow('No group field is called "size".');
    expect(() => draftDependencies(sampleBoard(), { lanes: "constructor" })).toThrow('No group field is called "constructor".');
  });

  test("draws one band and no band labels without a lanes field", () => {
    const flat = draftDependencies(parseDependenciesBoard({ template: "dependencies", title: "T", tasks: [{ id: "a", text: "A", blocks: ["b"] }, { id: "b", text: "B" }] }));
    expect(flat.elements.some((e) => e.id.startsWith("e39g:lane"))).toBe(false);
    expect(flat.elements.filter((e) => e.type === "arrow")).toHaveLength(1);
  });

  test("draws arrows from a card's right side to the next card's left side, bound at both ends", () => {
    const a = find(scene, elementIds.blocks("try-search", "search-ui"));
    const from = find(scene, elementIds.task("try-search"));
    const to = find(scene, elementIds.task("search-ui"));
    expect(a.elbowed).toBe(true);
    expect(a.startBinding?.elementId).toBe(from.id);
    expect(a.endBinding?.elementId).toBe(to.id);
    expect(a.x).toBeGreaterThan(from.x + from.width);
    const last = a.points!.at(-1)!;
    expect(a.x + last[0]).toBeLessThan(to.x);
    expect(from.boundElements).toContainEqual({ type: "arrow", id: a.id });
  });

  test("keeps every turn of an arrow in the gap between columns, however many arrows meet there", () => {
    const n = 8;
    const many = draftDependencies(
      parseDependenciesBoard({
        template: "dependencies",
        title: "T",
        tasks: [
          ...Array.from({ length: n }, (_, i) => ({ id: `s${i}`, text: `Start ${i}`, blocks: [`t${(i + 1) % n}`] })),
          ...Array.from({ length: n }, (_, i) => ({ id: `t${i}`, text: `Then ${i}` })),
        ],
      }),
    );
    const cardRight = find(many, elementIds.task("s0")).x + find(many, elementIds.task("s0")).width;
    const nextLeft = find(many, elementIds.task("t0")).x;
    const arrows = many.elements.filter((e) => e.type === "arrow");
    expect(arrows).toHaveLength(n);
    for (const a of arrows) for (const [x] of a.points!) expect(a.x + x, a.id).toBeGreaterThan(cardRight);
    for (const a of arrows) for (const [x] of a.points!) expect(a.x + x, a.id).toBeLessThan(nextLeft);
    // No two arrows turn at one place, where their uprights would lie along each other.
    const uprights = arrows.map((a) => a.x + a.points![1]![0]);
    expect(new Set(uprights).size).toBe(n);
  });

  test("never runs one arrow along another, as when one leaves a card at the height another enters a card", () => {
    // r's arrow leaves at the height app's arrow comes in, and both turn in the same gap.
    const board = draftDependencies(
      parseDependenciesBoard({
        template: "dependencies",
        title: "T",
        groups: { owner: [{ id: "you", label: "You" }, { id: "agent", label: "Agents" }] },
        lanes: "owner",
        tasks: [
          { id: "p", groups: { owner: "you" }, text: "Pick" },
          { id: "r", groups: { owner: "agent" }, text: "Rewrite", blocks: ["p"] },
          { id: "g", groups: { owner: "agent" }, text: "Grade", blocks: ["app"] },
          { id: "app", groups: { owner: "agent" }, text: "App" },
        ],
      }),
    );
    expectNoRunsAlong(board);
  });

  test("never runs one arrow along another across a column, where no order of turns helps", () => {
    // ship's arrow comes into its card at the height docs' arrow leaves, and runs across the column between.
    const board = draftDependencies(
      parseDependenciesBoard({
        template: "dependencies",
        title: "T",
        groups: { owner: [{ id: "you", label: "You" }, { id: "agent", label: "Agents" }] },
        lanes: "owner",
        tasks: [
          { id: "plan", groups: { owner: "agent" }, text: "Plan the work with the team today", tag: "Tag", status: "doing", blocks: ["ship"] },
          { id: "docs", groups: { owner: "you" }, text: "Read the docs", tag: "Tag", blocks: ["ship"] },
          { id: "spec", groups: { owner: "agent" }, text: "Spec the whole thing out in full detail", blocks: ["build"] },
          { id: "build", groups: { owner: "agent" }, text: "Build the app", tag: "Tag", blocks: ["ship"] },
          { id: "ship", groups: { owner: "you" }, text: "Ship the app", tag: "Tag" },
        ],
      }),
    );
    expectNoRunsAlong(board);
  });

  test("never runs two arrows under the cards at one height, even into different columns", () => {
    // Both arrows out of the first column go under the cards in between, to cards in two different columns.
    const board = draftDependencies(
      parseDependenciesBoard({
        template: "dependencies",
        title: "T",
        groups: { owner: [{ id: "you", label: "You" }, { id: "agent", label: "Agents" }] },
        lanes: "owner",
        tasks: [
          { id: "plan", groups: { owner: "you" }, text: "Plan some more test runs each week with care", tag: "Tag", status: "doing", blocks: ["ship"] },
          { id: "draw", groups: { owner: "agent" }, text: "Draw page maps", blocks: ["make", "mail"] },
          { id: "logs", groups: { owner: "you" }, text: "Read logs from each user each week", blocks: ["tell"] },
          { id: "make", groups: { owner: "you" }, text: "Make page work", blocks: ["test"] },
          { id: "test", groups: { owner: "agent" }, text: "Test page flow", blocks: ["ship"] },
          { id: "ship", groups: { owner: "you" }, text: "Ship site when each page will load", blocks: ["tell"] },
          { id: "mail", groups: { owner: "you" }, text: "Send mail when each page will load fast" },
          { id: "tell", groups: { owner: "you" }, text: "Tell team what came next" },
        ],
      }),
    );
    expectNoRunsAlong(board);
  });

  test("leaves off an arrow into a done task from one that isn't done, rather than draw it backwards", () => {
    const board = parseDependenciesBoard({
      template: "dependencies",
      title: "T",
      tasks: [
        { id: "a", text: "Not done yet", blocks: ["b"] },
        { id: "b", text: "Marked done anyway", status: "done" },
      ],
    });
    expect(draftDependencies(board).elements.some((e) => e.type === "arrow")).toBe(false);
    expect(describeBoard(board)).toContain('Done before its blocker, so the arrow isn\'t drawn: "Marked done anyway" is done, but "Not done yet", which blocks it, isn\'t.');
  });

  test("leaves off arrows from done tasks and arrows implied by others", () => {
    expect(scene.elements.some((e) => e.id === elementIds.blocks("pick-name", "store-copy"))).toBe(false);
    expect(scene.elements.some((e) => e.id === elementIds.blocks("store-copy", "submit"))).toBe(false);
    expect(scene.elements.some((e) => e.id === elementIds.blocks("screenshots", "submit"))).toBe(true);
  });

  test("puts a legend of the statuses under the title", () => {
    const labels = scene.elements.filter((e) => e.customData && (e.customData as any).e39g.kind === "legend" && e.type === "text").map((e) => e.text);
    expect(labels).toEqual(["Can start now", "In progress", "Blocked", "Done", "Small caps above a card: a note on that task"]);
  });

  test("puts notes under their card", () => {
    const note = scene.elements.find((e) => e.type === "text" && e.text === "20 min")!;
    const card = find(scene, elementIds.task("try-search"));
    expect(note.customData).toEqual({ e39g: { kind: "note", near: "try-search" } });
    expect(note.y).toBeGreaterThan(card.y + card.height);
  });
});

describe("orderTurns", () => {
  // A made-up cost of putting turn p left of turn q, the same every run.
  const costs = (n: number, seed: number) => {
    let s = seed;
    const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    const table = Array.from({ length: n }, () => Array.from({ length: n }, () => [0, 0, 1, 2, 100][Math.floor(rnd() * 5)]!));
    return (p: number, q: number) => table[p]![q]!;
  };
  const total = (order: number[], costLeftOf: (p: number, q: number) => number) =>
    order.reduce((s, p, i) => s + order.slice(i + 1).reduce((t, q) => t + costLeftOf(p, q), 0), 0);
  const orders = (rest: number[]): number[][] => (rest.length ? rest.flatMap((t, i) => orders(rest.filter((_, j) => j !== i)).map((o) => [t, ...o])) : [[]]);

  test("finds the cheapest order of all", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const n = 2 + (seed % 6);
      const costLeftOf = costs(n, seed);
      const turns = Array.from({ length: n }, (_, i) => i);
      const order = orderTurns(turns, costLeftOf);
      expect([...order].sort()).toEqual(turns);
      expect(total(order, costLeftOf), `seed ${seed}`).toBe(Math.min(...orders(turns).map((o) => total(o, costLeftOf))));
    }
  });

  test("puts a turn right of the one whose run leads into it, even among many", () => {
    // Turn 0 left of turn 1 costs the most, and so on up; any other pair costs nothing.
    for (const n of [3, 12, 15]) {
      const turns = Array.from({ length: n }, (_, i) => i);
      const order = orderTurns(turns, (p, q) => (q === p + 1 ? 100 : 0));
      expect(order).toEqual([...turns].reverse());
    }
  });
});

describe("describeBoard", () => {
  test("lists what can start, split groups other than owners, and arrows left off as implied", () => {
    expect(describeBoard(sampleBoard())).toEqual([
      "Can start now: Index the recipes; Write the store page; Test photo upload on a phone",
      "Split: Search PR waits on Try search on ten recipes in the middle.",
      'Implied, so not drawn: "Write the store page" blocks "Submit for review" already follows from other arrows.',
    ]);
  });
});

describe("in Excalidraw itself", () => {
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

  test("loads a drafted board, keeping e39g's data, every arrow binding and every arrow point", () => {
    for (const scene of [draftDependencies(sampleBoard()), draftDependencies(sampleBoard(), { lanes: "pr" })]) {
      const restored = excalidraw.restoreElements(scene.elements as any, null) as any[];
      expect(restored).toHaveLength(scene.elements.length);
      for (const el of scene.elements) {
        const r = restored.find((x) => x.id === el.id);
        expect(r, el.id).toBeDefined();
        expect(r.customData ?? null).toEqual(el.customData ?? null);
        if (el.type === "arrow") {
          expect(r.startBinding?.elementId).toBe(el.startBinding?.elementId);
          expect(r.endBinding?.elementId).toBe(el.endBinding?.elementId);
          expect(r.points).toEqual(el.points);
        }
      }
    }
  });

  test("survives being saved again by Excalidraw", () => {
    const scene = draftDependencies(sampleBoard());
    const restored = excalidraw.restoreElements(scene.elements as any, null);
    const saved = JSON.parse(excalidraw.serializeAsJSON(restored, {}, {}, "local"));
    expect(saved.elements.find((e: any) => e.id === elementIds.taskDot("index-recipes")).groupIds).toEqual([elementIds.taskGroup("index-recipes")]);
    expect(saved.elements.find((e: any) => e.id === elementIds.task("screenshots")).customData.e39g.groups).toEqual({ owner: "agent", pr: "store" });
  });
});
