import { describe, expect, test } from "vitest";
import { formatImpactUrgencyBoard, starterImpactUrgencyBoard } from "./board-file.js";
import { describeBoard } from "./draft.js";
import { sampleBoard } from "./fixtures.js";
import { inOrder, zoneOf } from "./order.js";
import { BoardFileError, impactUrgencyJsonSchema, parseImpactUrgencyBoard } from "./schema.js";

const task = { id: "a", text: "A", impact: 50, urgency: 50 };
const minimal = { template: "impact-urgency", title: "T", tasks: [task] };

describe("parseImpactUrgencyBoard", () => {
  test("accepts the example and the starter", () => {
    expect(sampleBoard().tasks).toHaveLength(12);
    expect(parseImpactUrgencyBoard(starterImpactUrgencyBoard("X")).title).toBe("X");
  });

  test.each([
    ["a duplicate id", { ...minimal, tasks: [task, task] }, 'duplicate task id "a"'],
    ["a score over 100", { ...minimal, tasks: [{ ...task, impact: 101 }] }, "tasks.0.impact"],
    ["a task without a score", { ...minimal, tasks: [{ id: "a", text: "A", impact: 5 }] }, "tasks.0.urgency"],
    ["an unknown effort", { ...minimal, tasks: [{ ...task, effort: "year" }] }, "tasks.0.effort"],
    ["axis words too long to fit", { ...minimal, axes: { impact: { high: "x".repeat(31) } } }, "axes.impact.high"],
    ["a stop line after part of a task", { ...minimal, stop: { after: 1.5 } }, "stop.after"],
    ["a note near an unknown task", { ...minimal, notes: [{ text: "n", near: "b" }] }, 'notes.0.near: no task has the id "b"'],
    ["an unknown field", { ...minimal, lanes: [] }, "lanes"],
  ])("rejects %s", (_name, value, message) => {
    expect(() => parseImpactUrgencyBoard(value)).toThrow(BoardFileError);
    expect(() => parseImpactUrgencyBoard(value)).toThrow(message);
  });
});

test("the order is by distance from the top right corner, higher impact first on a tie", () => {
  const at = (id: string, impact: number, urgency: number) => ({ id, impact, urgency });
  expect(inOrder([at("low", 10, 10), at("urgent", 60, 80), at("matters", 80, 60), at("both", 90, 90)]).map((t) => t.id)).toEqual(["both", "matters", "urgent", "low"]);
});

test("tasks exactly as far from the corner count as a tie, even when their distance isn't a whole number", () => {
  // Both are √5200 away, which Math.hypot rounds differently for each.
  const board = parseImpactUrgencyBoard({
    ...minimal,
    tasks: [
      { id: "lower", text: "Lower", impact: 60, urgency: 40 },
      { id: "higher", text: "Higher", impact: 76, urgency: 32 },
    ],
    stop: { after: 1 },
  });
  expect(inOrder(board.tasks).map((t) => t.id)).toEqual(["higher", "lower"]);
  expect(describeBoard(board)).toEqual(['Above "This week stops here": Higher']);
});

test("a task on a middle line is in the lower zone", () => {
  expect(zoneOf({ impact: 50, urgency: 51 })).toBe("hand");
  expect(zoneOf({ impact: 51, urgency: 50 })).toBe("schedule");
});

test("the board file round-trips, and leaves out empty optional parts", () => {
  const text = formatImpactUrgencyBoard(sampleBoard());
  expect(formatImpactUrgencyBoard(parseImpactUrgencyBoard(JSON.parse(text)))).toBe(text);
  expect(JSON.parse(formatImpactUrgencyBoard(parseImpactUrgencyBoard({ ...minimal, axes: { impact: {} }, notes: [] })))).toEqual({ $schema: impactUrgencyJsonSchema().$id, ...minimal });
});
