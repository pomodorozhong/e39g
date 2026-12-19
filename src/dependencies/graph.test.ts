import { describe, expect, test } from "vitest";
import { sampleBoard } from "./fixtures.js";
import { findLoop, Graph } from "./graph.js";

const graph = () => new Graph(sampleBoard().tasks);

describe("findLoop", () => {
  test("finds no loop in a plan that can finish", () => {
    expect(findLoop(sampleBoard().tasks)).toBeNull();
  });

  test("names the tasks of a loop in order", () => {
    const tasks = [
      { id: "a", blocks: ["b"] },
      { id: "b", blocks: ["c"] },
      { id: "c", blocks: ["a"] },
      { id: "d", blocks: ["a"] },
    ];
    expect(findLoop(tasks)).toEqual(["a", "b", "c"]);
  });
});

describe("Graph", () => {
  test("orders every task after its blockers, file order breaking ties", () => {
    const g = graph();
    expect(g.order).toEqual(["pick-name", "index-recipes", "try-search", "search-ui", "store-copy", "screenshots", "test-photos", "submit"]);
    for (const e of g.edges) expect(g.order.indexOf(e.from)).toBeLessThan(g.order.indexOf(e.to));
  });

  test("works out readiness from the arrows, counting tasks in progress as able to start", () => {
    const g = graph();
    expect(g.readiness("pick-name")).toBe("done");
    expect(g.readiness("index-recipes")).toBe("go");
    expect(g.readiness("store-copy")).toBe("go");
    expect(g.readiness("try-search")).toBe("blocked");
    expect(g.canStart()).toEqual(["index-recipes", "store-copy", "test-photos"]);
  });

  test("counts the unfinished tasks in a row in front of each task", () => {
    const g = graph();
    expect(g.wait("pick-name")).toBe(-1);
    expect(g.wait("store-copy")).toBe(0);
    expect(g.wait("screenshots")).toBe(1);
    expect(g.wait("try-search")).toBe(1);
    expect(g.wait("search-ui")).toBe(2);
    expect(g.wait("submit")).toBe(3);
  });

  test("marks an arrow implied when another path already leads there", () => {
    const g = graph();
    const implied = g.edges.filter((e) => e.implied).map((e) => `${e.from}>${e.to}`);
    expect(implied).toEqual(["store-copy>submit"]);
    expect(g.drawnEdges().map((e) => `${e.from}>${e.to}`)).not.toContain("store-copy>submit");
  });

  test("leaves arrows from done tasks undrawn", () => {
    expect(graph().drawnEdges().some((e) => e.from === "pick-name")).toBe(false);
  });

  test("leaves arrows into done tasks undrawn, and doesn't count a path through a done task as implying an arrow", () => {
    // "a" isn't done but blocks "b", which is: "b" sits in the Done column, left of "a". The path a → b → c
    // goes through a done task, whose arrows aren't drawn, so the arrow a → c is the only one showing why c waits.
    const g = new Graph([{ id: "a", blocks: ["b", "c"] }, { id: "b", status: "done", blocks: ["c"] }, { id: "c" }]);
    expect(g.drawnEdges().map((e) => `${e.from}>${e.to}`)).toEqual(["a>c"]);
    expect(g.doneBeforeBlocker().map((e) => `${e.from}>${e.to}`)).toEqual(["a>b"]);
    expect(g.edges.some((e) => e.implied)).toBe(false);
  });

  test("finds a group split by a task outside it", () => {
    expect(graph().splits("pr", ["search", "store"])).toEqual([{ group: "search", outside: ["try-search"] }]);
  });

  test("doesn't count a split once the task in the middle, or the group's first part, is done", () => {
    const done = (...ids: string[]) => new Graph(sampleBoard().tasks.map((t) => (ids.includes(t.id) ? { ...t, status: "done" as const } : t)));
    expect(done("try-search").splits("pr", ["search", "store"])).toEqual([]);
    expect(done("index-recipes").splits("pr", ["search", "store"])).toEqual([]);
  });

  test("doesn't count a split through a done task, since a done task blocks nothing", () => {
    // "c" is outside the group and waits on "m", but the only way on to "o" is through "d", which is done.
    const g = new Graph([
      { id: "m", groups: { pr: "g" }, blocks: ["c"] },
      { id: "c", blocks: ["d"] },
      { id: "d", status: "done", blocks: ["o"] },
      { id: "o", groups: { pr: "g" } },
    ]);
    expect(g.readiness("o")).toBe("go");
    expect(g.splits("pr", ["g"])).toEqual([]);
  });

  test("refuses a loop", () => {
    expect(() => new Graph([{ id: "a", blocks: ["b"] }, { id: "b", blocks: ["a"] }])).toThrow("loop");
  });
});
