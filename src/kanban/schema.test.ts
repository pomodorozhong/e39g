import { describe, expect, test } from "vitest";
import { formatKanbanBoard, starterKanbanBoard } from "./board-file.js";
import { sampleBoard } from "./fixtures.js";
import { BoardFileError, kanbanJsonSchema, parseKanbanBoard } from "./schema.js";

const minimal = { template: "kanban", title: "T", columns: [{ id: "a", label: "A" }], cards: [] };

describe("parseKanbanBoard", () => {
  test("accepts a full board", () => {
    expect(sampleBoard().cards).toHaveLength(5);
  });

  test("defaults cards to an empty list", () => {
    const { cards, ...rest } = minimal;
    expect(parseKanbanBoard(rest).cards).toEqual([]);
  });

  test.each([
    ["an unknown column", { ...minimal, cards: [{ id: "c", column: "nope", text: "x" }] }, 'cards.0.column: no column has the id "nope"'],
    ["a duplicate card id", { ...minimal, cards: [{ id: "c", column: "a", text: "x" }, { id: "c", column: "a", text: "y" }] }, 'duplicate card id "c"'],
    ["a missing lane", { ...minimal, lanes: [{ id: "l", label: "L" }], cards: [{ id: "c", column: "a", text: "x" }] }, "each card needs one"],
    ["a lane on a board without lanes", { ...minimal, cards: [{ id: "c", column: "a", lane: "l", text: "x" }] }, "the board has no lanes"],
    ["a link to an unknown card", { ...minimal, cards: [{ id: "c", column: "a", text: "x" }], links: [{ from: "c", to: "d" }] }, 'links.0.to: no card has the id "d"'],
    ["an unknown field", { ...minimal, colour: "red" }, "colour"],
    ["a bad id", { ...minimal, columns: [{ id: "has space", label: "A" }] }, "columns.0.id"],
    ["another template", { ...minimal, template: "gantt" }, "template"],
  ])("rejects %s", (_name, value, message) => {
    expect(() => parseKanbanBoard(value)).toThrow(BoardFileError);
    expect(() => parseKanbanBoard(value)).toThrow(message);
  });
});

describe("formatKanbanBoard", () => {
  test("writes a stable file that parses back to the same board", () => {
    const text = formatKanbanBoard(sampleBoard());
    expect(formatKanbanBoard(parseKanbanBoard(JSON.parse(text)))).toBe(text);
    expect(JSON.parse(text).$schema).toContain("schema/kanban.json");
  });

  test("leaves out empty optional lists", () => {
    const text = formatKanbanBoard(parseKanbanBoard(minimal));
    expect(Object.keys(JSON.parse(text))).toEqual(["$schema", "template", "title", "columns", "cards"]);
  });

  test("the starter board is valid", () => {
    expect(() => parseKanbanBoard(starterKanbanBoard())).not.toThrow();
  });
});

test("the JSON schema describes the board file", () => {
  const schema = kanbanJsonSchema() as { $id: string; required: string[] };
  expect(schema.$id).toContain("schema/kanban.json");
  expect(schema.required).toEqual(expect.arrayContaining(["template", "title", "columns"]));
});
