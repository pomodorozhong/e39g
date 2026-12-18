import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { formatDependenciesBoard } from "./board-file.js";
import { sampleBoard } from "./fixtures.js";
import { BoardFileError, dependenciesJsonSchema, parseDependenciesBoard } from "./schema.js";

const minimal = { template: "dependencies", title: "T", tasks: [{ id: "a", text: "A" }] };
const grouped = { ...minimal, groups: { owner: [{ id: "you", label: "You" }] } };

describe("parseDependenciesBoard", () => {
  test("accepts a full board, and a board with no groups", () => {
    expect(sampleBoard().tasks).toHaveLength(8);
    expect(parseDependenciesBoard(minimal).tasks).toHaveLength(1);
  });

  test("accepts the example in examples/", async () => {
    const example = JSON.parse(await readFile(new URL("../../examples/launch.json", import.meta.url), "utf8"));
    expect(parseDependenciesBoard(example).lanes).toBe("owner");
  });

  test.each([
    ["a duplicate task id", { ...minimal, tasks: [{ id: "a", text: "A" }, { id: "a", text: "B" }] }, 'duplicate task id "a"'],
    ["a blocks id that doesn't exist", { ...minimal, tasks: [{ id: "a", text: "A", blocks: ["b"] }] }, 'tasks.0.blocks.0: no task has the id "b"'],
    ["a task blocking itself", { ...minimal, tasks: [{ id: "a", text: "A", blocks: ["a"] }] }, "a task can't block itself"],
    ["the same task blocked twice", { ...minimal, tasks: [{ id: "a", text: "A", blocks: ["b", "b"] }, { id: "b", text: "B" }] }, '"b" is listed twice'],
    [
      "a loop",
      { ...minimal, tasks: [{ id: "a", text: "Write", blocks: ["b"] }, { id: "b", text: "Review", blocks: ["a"] }] },
      'in a loop, so none of them could ever start: "Write" → "Review" → "Write"',
    ],
    ["lanes naming no group field", { ...grouped, lanes: "pr" }, 'lanes: no group field is called "pr"'],
    ["a task in an unknown group field", { ...grouped, tasks: [{ id: "a", text: "A", groups: { pr: "x" } }] }, 'tasks.0.groups.pr: no group field is called "pr"'],
    ["lanes naming a built-in object key", { ...grouped, lanes: "toString" }, 'lanes: no group field is called "toString"'],
    ["a task in a group field named like a built-in object key", { ...grouped, tasks: [{ id: "a", text: "A", groups: { constructor: "x" } }] }, 'tasks.0.groups.constructor: no group field is called "constructor"'],
    ["a task with an unknown group value", { ...grouped, tasks: [{ id: "a", text: "A", groups: { owner: "bob" } }] }, 'no owner has the id "bob"'],
    ["a duplicate group value", { ...minimal, groups: { owner: [{ id: "you", label: "You" }, { id: "you", label: "Me" }] } }, 'duplicate owner id "you"'],
    ["a status of blocked", { ...minimal, tasks: [{ id: "a", text: "A", status: "blocked" }] }, "tasks.0.status"],
    ["a tag too long for one line", { ...minimal, tasks: [{ id: "a", text: "A", tag: "x".repeat(41) }] }, "tasks.0.tag"],
    ["a note near an unknown task", { ...minimal, notes: [{ text: "n", near: "b" }] }, 'notes.0.near: no task has the id "b"'],
    ["an unknown field", { ...minimal, owners: [] }, "owners"],
    ["another template", { ...minimal, template: "kanban" }, "template"],
  ])("rejects %s", (_name, value, message) => {
    expect(() => parseDependenciesBoard(value)).toThrow(BoardFileError);
    expect(() => parseDependenciesBoard(value)).toThrow(message);
  });
});

describe("formatDependenciesBoard", () => {
  test("round-trips a board and always gives the same text", () => {
    const text = formatDependenciesBoard(sampleBoard());
    expect(formatDependenciesBoard(parseDependenciesBoard(JSON.parse(text)))).toBe(text);
    expect(JSON.parse(text).$schema).toBe("https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/dependencies.json");
  });

  test("leaves out empty optional parts", () => {
    const text = JSON.parse(formatDependenciesBoard(parseDependenciesBoard({ ...minimal, tasks: [{ id: "a", text: "A", blocks: [], data: {} }] })));
    expect(text).toEqual({ $schema: expect.any(String), template: "dependencies", title: "T", tasks: [{ id: "a", text: "A" }] });
  });
});

test("the JSON schema has its published id", () => {
  expect(dependenciesJsonSchema().$id).toBe("https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/dependencies.json");
});
