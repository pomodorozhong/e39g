import { describe, expect, test } from "vitest";
import { sampleBoard } from "./fixtures.js";
import { finishOf, schedule } from "./schedule.js";
import { parseGanttBoard, type GanttBoard } from "./schema.js";
import { when } from "./time.js";

/** Each task's sittings, as words. */
const times = (board: GanttBoard) =>
  Object.fromEntries([...schedule(board)].map(([id, p]) => [id, p.sittings.map(([a, b]) => `${when(a)} to ${when(b)}`)]));
const withTask = (id: string, change: Partial<GanttBoard["tasks"][number]>) => {
  const board = sampleBoard();
  return { ...board, tasks: board.tasks.map((t) => (t.id === id ? { ...t, ...change } : t)) };
};
/** One worker, "you", with the given hours, and tasks of the given estimates. */
const plan = (you: object, ...tasks: object[]) =>
  parseGanttBoard({
    template: "gantt",
    title: "Plan",
    now: "2026-12-18T19:00",
    groups: { owner: [{ id: "you", label: "You" }] },
    calendar: { you },
    tasks: tasks.map((t, i) => ({ id: `t${i}`, text: "Task", groups: { owner: "you" }, ...t })),
  });

describe("schedule", () => {
  test("puts tasks after their blockers, inside their owner's hours, one at a time", () => {
    const t = times(sampleBoard());
    expect(t.menu).toEqual(["Fri 18 Dec 19:00 to Fri 18 Dec 19:45"]);
    expect(t.print).toEqual(["Fri 18 Dec 19:45 to Fri 18 Dec 20:15"]);
    expect(t.dough).toEqual(["Fri 18 Dec 19:45 to Fri 18 Dec 20:45"]);
    expect(t.bake).toEqual(["Fri 18 Dec 20:45 to Sat 19 Dec 00:45"]);
    // The loaves are ready at night, but nobody is there to taste them until the morning.
    expect(t.taste).toEqual(["Sat 19 Dec 10:00 to Sat 19 Dec 10:15"]);
  });

  test("fills the hours other tasks leave free with filler, over several sittings", () => {
    expect(times(sampleBoard()).shelves).toEqual(["Fri 18 Dec 20:45 to Fri 18 Dec 22:00", "Sat 19 Dec 10:45 to Sat 19 Dec 12:30", "Sat 19 Dec 14:00 to Sat 19 Dec 15:00"]);
  });

  test("draws a done task where it finished, or as ending now, and lets it block nothing", () => {
    expect(times(sampleBoard()).permit).toEqual(["Fri 18 Dec 16:00 to Fri 18 Dec 17:00"]);
    expect(times(withTask("permit", { finished: undefined })).permit).toEqual(["Fri 18 Dec 18:00 to Fri 18 Dec 19:00"]);
    // Done before its blocker is.
    expect(times(withTask("print", { status: "done" })).print).toEqual(["Fri 18 Dec 18:30 to Fri 18 Dec 19:00"]);
  });

  test("starts a pinned task no earlier than its pin, and what it blocks after it", () => {
    const t = times(withTask("menu", { notBefore: "2026-12-18T20:00" }));
    expect(t.menu).toEqual(["Fri 18 Dec 20:00 to Fri 18 Dec 20:45"]);
    expect(t.print).toEqual(["Fri 18 Dec 20:45 to Fri 18 Dec 21:15"]);
    expect(times(withTask("menu", { notBefore: "2026-12-01T09:00" })).menu).toEqual(times(sampleBoard()).menu);
  });

  test("runs a parallel owner's tasks side by side, and anyone else's in file order", () => {
    const two = [{ estimate: "1h" }, { estimate: "1h" }];
    expect(times(plan({ parallel: true }, ...two)).t1).toEqual(["Fri 18 Dec 19:00 to Fri 18 Dec 20:00"]);
    expect(times(plan({}, ...two)).t1).toEqual(["Fri 18 Dec 20:00 to Fri 18 Dec 21:00"]);
  });

  test("keeps a task of more than two weeks whole for an owner who works at any hour", () => {
    const board = plan({}, { estimate: "24h", notBefore: "2026-12-20T00:00" }, { estimate: "337h" });
    expect(schedule(board).get("t1")!.sittings).toHaveLength(1);
  });

  test("keeps a task whole when some stretch of hours is long enough, and splits it when none is", () => {
    const evenings = { weekdays: [["19:00", "21:00"]], weekends: [["10:00", "14:00"]] };
    expect(times(plan(evenings, { estimate: "3h" })).t0).toEqual(["Sat 19 Dec 10:00 to Sat 19 Dec 13:00"]);
    expect(times(plan(evenings, { estimate: "5h" })).t0).toEqual(["Fri 18 Dec 19:00 to Fri 18 Dec 21:00", "Sat 19 Dec 10:00 to Sat 19 Dec 13:00"]);
  });

  test("works through midnight when the hours meet there", () => {
    expect(times(plan({ every: [["00:00", "24:00"]] }, { estimate: "10h" })).t0).toEqual(["Fri 18 Dec 19:00 to Sat 19 Dec 05:00"]);
  });

  test("finds room for a plan longer than the hours of a few weeks", () => {
    expect(times(plan({ weekends: [["10:00", "10:15"]] }, { estimate: "2h30m" })).t0).toHaveLength(10);
    expect(times(plan({ weekends: [["10:00", "11:00"]] }, ...Array.from({ length: 9 }, () => ({ estimate: "1h" })))).t8).toEqual(["Sat 16 Jan 10:00 to Sat 16 Jan 11:00"]);
  });

  test("the plan finishes with its goal, or with its last task when it has none", () => {
    const finish = (board: GanttBoard) => finishOf(board, schedule(board))?.task.id;
    expect(finish(sampleBoard())).toBe("open");
    expect(finish(withTask("open", { kind: undefined }))).toBe("shelves");
    expect(finish(plan({}, { estimate: "1h", status: "done" }))).toBeUndefined();
  });
});
