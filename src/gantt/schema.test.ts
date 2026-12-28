import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { formatGanttBoard, starterGanttBoard } from "./board-file.js";
import { sampleBoard } from "./fixtures.js";
import { parseGanttBoard } from "./schema.js";
import { formatEstimate, parseEstimate, parseTime, when } from "./time.js";

type Json = Record<string, any>;
/** The sample board as JSON, with one edit made to it. */
const edited = (edit: (board: Json) => void) => {
  const board = JSON.parse(formatGanttBoard(sampleBoard()));
  edit(board);
  return () => parseGanttBoard(board);
};

describe("times and estimates", () => {
  test("reads and writes estimates", () => {
    expect(["45m", "2h", "1h30m", "90m"].map(parseEstimate)).toEqual([45, 120, 90, 90]);
    expect([45, 120, 90].map(formatEstimate)).toEqual(["45m", "2h", "1h30m"]);
    expect(["", "0m", "2", "1.5h", "30m1h", "h"].map(parseEstimate)).toEqual([null, null, null, null, null, null]);
  });

  test("names a time by its day, and knows which dates exist", () => {
    expect(when(parseTime("2026-12-18T19:45")!)).toBe("Fri 18 Dec 19:45");
    expect(parseTime("2026-02-31T10:00")).toBeNull();
    expect(parseTime("2026-02-28T24:30")).toBeNull();
  });
});

describe("the gantt board file", () => {
  test("round-trips through its own format", () => {
    const text = formatGanttBoard(sampleBoard());
    expect(parseGanttBoard(JSON.parse(text))).toEqual({ $schema: expect.any(String), ...sampleBoard() });
    expect(formatGanttBoard(parseGanttBoard(JSON.parse(text)))).toBe(text);
  });

  test("the example and the starter board are valid", () => {
    expect(() => parseGanttBoard(JSON.parse(readFileSync(new URL("../../examples/subtitles.json", import.meta.url), "utf8")))).not.toThrow();
    const starter = starterGanttBoard("Shed", parseTime("2026-12-18T19:45")!);
    expect(parseGanttBoard(starter).now).toBe("2026-12-18T09:00");
  });

  test.each<[string, (b: Json) => void, RegExp]>([
    ["a date that doesn't exist", (b) => (b.now = "2026-02-31T10:00"), /now: there is no such date/],
    ["an estimate in words", (b) => (b.tasks[1].estimate = "an hour"), /tasks\.1\.estimate: write an estimate as/],
    ["hours that pass midnight", (b) => (b.calendar.you = { every: [["22:00", "02:00"]] }), /split hours that pass midnight/],
    ["hours that overlap", (b) => (b.calendar.you = { every: [["09:00", "12:00"], ["11:00", "13:00"]] }), /calendar\.you\.every\.1: must start after/],
    ["both every and weekdays", (b) => (b.calendar.you = { every: [["09:00", "12:00"]], weekdays: [["09:00", "12:00"]] }), /use either every/],
    ["an owner with no hours at all", (b) => (b.calendar.you = { weekdays: [], weekends: [] }), /no hours at all/],
    ["hours for someone unknown", (b) => (b.calendar.cat = { parallel: true }), /calendar\.cat: no owner has the id/],
    ["a finish time on an unfinished task", (b) => (b.tasks[1].finished = "2026-12-18T10:00"), /only a done task/],
    ["a finish time after now", (b) => (b.tasks[0].finished = "2026-12-19T10:00"), /after the board's now/],
    ["a blocker that isn't there", (b) => (b.tasks[1].blocks = ["nope"]), /no task has the id "nope"/],
    ["a group field named like an object's own", (b) => (b.tasks[1].groups = { constructor: "you" }), /no group field is called "constructor"/],
    ["a loop", (b) => (b.tasks[6].blocks = ["menu"]), /block each other in a loop/],
  ])("refuses %s", (_, edit, message) => {
    expect(edited(edit)).toThrow(message);
  });
});
