import { describe, expect, test } from "vitest";
import { rectangle, text } from "../excalidraw/elements.js";
import { draftKanban, elementIds } from "./draft.js";
import { dragCard, draftCopy, find, remove, sampleBoard } from "./fixtures.js";
import { shapeCode } from "./ids.js";
import { describeChange, readKanban, type Change } from "./read.js";
import { BoardFileError, parseKanbanBoard } from "./schema.js";

const COLUMN_STEP = 340; // column width plus gap

function changesOf(scene: unknown, before = sampleBoard()) {
  const result = readKanban(scene, before);
  return { ...result, changes: result.changes as Change[] };
}

/** A card the way a person adds one in Excalidraw: a shape with words, no e39g data. */
function personCard(id: string, words: string, x: number, y: number, frameId: string | null) {
  const box = rectangle(id, x, y, 260, 64);
  box.frameId = frameId;
  box.boundElements = [{ type: "text", id: `${id}-t` }];
  const label = text(`${id}-t`, x + 20, y + 20, words, { containerId: id });
  label.frameId = frameId;
  return [box, label];
}

describe("reading an unchanged drawing", () => {
  test("gives back the board it was drafted from, with no changes", () => {
    const { board, changes, warnings } = changesOf(draftKanban(sampleBoard()));
    expect(board).toEqual(sampleBoard());
    expect(changes).toEqual([]);
    expect(warnings).toEqual([]);
  });

  test("keeps the board's font, with or without the board file", () => {
    const board = { ...sampleBoard(), font: "code" as const };
    expect(readKanban(draftKanban(board), board).board.font).toBe("code");
    expect(readKanban(draftKanban(board)).board.font).toBe("code");
    expect(readKanban(draftKanban(sampleBoard()), sampleBoard()).board.font).toBeUndefined();
  });

  test("lists no changes without a board file to compare with", () => {
    expect(readKanban(draftKanban(sampleBoard())).changes).toBeNull();
  });
});

describe("cards", () => {
  test("a card dragged into another column has moved", () => {
    const scene = draftCopy();
    dragCard(scene, "clean-flat", COLUMN_STEP, 0, "wed");
    const { board, changes } = changesOf(scene);
    expect(changes).toContainEqual({
      type: "card-moved",
      card: "clean-flat",
      text: "Clean the old flat",
      from: { column: "tue", lane: "home" },
      to: { column: "wed", lane: "home" },
    });
    expect(board.cards.find((c) => c.id === "clean-flat")?.column).toBe("wed");
  });

  test("the column comes from where the card sits when the editor didn't set its frame", () => {
    const scene = draftCopy();
    dragCard(scene, "clean-flat", COLUMN_STEP, 0, "");
    expect(changesOf(scene).board.cards.find((c) => c.id === "clean-flat")?.column).toBe("wed");
  });

  test("a card left outside every column goes to the nearest one, with a warning", () => {
    const scene = draftCopy();
    dragCard(scene, "hand-keys", 600, 0, "");
    const { board, warnings } = changesOf(scene);
    expect(board.cards.find((c) => c.id === "hand-keys")?.column).toBe("wed");
    expect(warnings.join()).toContain('"Hand over the keys" is outside every column');
  });

  test("a card dragged into another lane has moved", () => {
    const scene = draftCopy();
    const work = find(scene, elementIds.lane("work"));
    const card = find(scene, elementIds.card("pack-books"));
    dragCard(scene, "pack-books", 0, work.y + 20 - card.y);
    expect(changesOf(scene).changes).toContainEqual(
      expect.objectContaining({ type: "card-moved", card: "pack-books", to: { column: "mon", lane: "work" } }),
    );
  });

  test("swapping two cards in a column reorders them", () => {
    const scene = draftCopy();
    const a = find(scene, elementIds.card("pack-books"));
    const b = find(scene, elementIds.card("book-van"));
    const dy = b.y - a.y;
    dragCard(scene, "pack-books", 0, dy + 10);
    dragCard(scene, "book-van", 0, -dy);
    const { board, changes } = changesOf(scene);
    expect(changes).toContainEqual({ type: "cards-reordered", column: "mon", lane: "home", order: ["book-van", "pack-books"] });
    expect(board.cards.map((c) => c.id).slice(0, 2)).toEqual(["book-van", "pack-books"]);
  });

  test("editing a card's words is an edit", () => {
    const scene = draftCopy();
    const words = find(scene, elementIds.cardText("send-report"));
    words.text = words.originalText = "Send the yearly report";
    expect(changesOf(scene).changes).toEqual([
      { type: "card-edited", card: "send-report", from: "Send the monthly report", to: "Send the yearly report" },
    ]);
  });

  test("changing a card's fill changes its colour", () => {
    const scene = draftCopy();
    find(scene, elementIds.card("book-van")).backgroundColor = "#ffa8a8";
    const { board, changes } = changesOf(scene);
    expect(board.cards.find((c) => c.id === "book-van")?.color).toBe("red");
    expect(changes).toEqual([{ type: "card-recolored", card: "book-van", text: "Book the van", from: "grey", to: "red" }]);
    expect(describeChange(changes[0], board)).toBe('Made "Book the van" red (it was grey).');
  });

  test("a card with no fill is grey", () => {
    const scene = draftCopy();
    find(scene, elementIds.card("book-van")).backgroundColor = "transparent";
    expect(changesOf(scene).changes).toEqual([]);
  });

  test("a shape with words that a person added is a new card", () => {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Buy tape", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const { board, changes } = changesOf(scene);
    const id = `buy-tape-${shapeCode("abc")}`;
    expect(changes).toContainEqual({ type: "card-added", card: id, text: "Buy tape", column: "tue", lane: "work" });
    expect(board.cards.find((c) => c.id === id)).toEqual({ id, column: "tue", lane: "work", text: "Buy tape" });
  });

  test("a deleted card is removed, and so are its arrows", () => {
    const scene = draftCopy();
    remove(scene, elementIds.card("hand-keys"), elementIds.cardText("hand-keys"));
    const { changes } = changesOf(scene);
    expect(changes).toContainEqual({ type: "card-removed", card: "hand-keys", text: "Hand over the keys" });
    expect(changes).toContainEqual({ type: "link-removed", from: "hand-keys", to: "clean-flat", label: "waits on" });
  });

  test("a copied card is a new card, and the original keeps its id and data", () => {
    const scene = draftCopy();
    const copy = structuredClone(find(scene, elementIds.card("pack-books")));
    const copyText = structuredClone(find(scene, elementIds.cardText("pack-books")));
    copy.id = "copy1";
    copy.boundElements = [{ type: "text", id: "copy1-t" }];
    copy.x += COLUMN_STEP;
    copy.frameId = elementIds.column("tue");
    copyText.id = "copy1-t";
    copyText.containerId = "copy1";
    copyText.x += COLUMN_STEP;
    scene.elements.push(copy, copyText);
    const { board, changes } = changesOf(scene);
    expect(changes).toContainEqual(expect.objectContaining({ type: "card-added", card: `pack-the-books-${shapeCode("copy1")}`, column: "tue" }));
    expect(board.cards.find((c) => c.id === "pack-books")).toMatchObject({ column: "mon", data: { boxes: 4 } });
  });

  test("data the agent adds to the board file after drafting is kept, for drafted and added cards alike", () => {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Buy tape", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const { board } = changesOf(scene);
    for (const card of board.cards) {
      if (card.id === `buy-tape-${shapeCode("abc")}`) card.data = { issue: 42 };
      if (card.id === "book-van") card.data = { issue: 7 };
      if (card.id === "pack-books") delete card.data;
    }
    const again = changesOf(scene, board);
    expect(again.changes).toEqual([]);
    expect(again.board.cards.find((c) => c.id === `buy-tape-${shapeCode("abc")}`)?.data).toEqual({ issue: 42 });
    expect(again.board.cards.find((c) => c.id === "book-van")?.data).toEqual({ issue: 7 });
    expect(again.board.cards.find((c) => c.id === "pack-books")?.data).toBeUndefined();
  });
});

describe("arrows and notes", () => {
  test("an arrow attached to two cards is a link", () => {
    const scene = draftCopy();
    scene.elements.push({
      ...rectangle("arr", 0, 0, 10, 10),
      type: "arrow",
      startBinding: { elementId: elementIds.card("send-report"), focus: 0, gap: 4 },
      endBinding: { elementId: elementIds.card("book-van"), focus: 0, gap: 4 },
    });
    expect(changesOf(scene).changes).toEqual([{ type: "link-added", from: "send-report", to: "book-van" }]);
  });

  test("an arrow with a loose end is left out, with a warning", () => {
    const scene = draftCopy();
    scene.elements.push({ ...rectangle("arr", 0, 0, 10, 10), type: "arrow", startBinding: { elementId: elementIds.card("send-report"), focus: 0, gap: 4 }, endBinding: null });
    const { changes, warnings } = changesOf(scene);
    expect(changes).toEqual([]);
    expect(warnings.join()).toContain("isn't attached to a card at both ends");
  });

  test("text next to a card is a note on it, and text far away is a loose note", () => {
    const scene = draftCopy();
    const card = find(scene, elementIds.card("clean-flat"));
    scene.elements.push(text("n1", card.x, card.y + card.height + 10, "Needs a ladder"));
    scene.elements.push(text("n2", 2000, 2000, "Celebrate after"));
    const { changes } = changesOf(scene);
    expect(changes).toContainEqual({ type: "note-added", text: "Needs a ladder", near: "clean-flat" });
    expect(changes).toContainEqual({ type: "note-added", text: "Celebrate after" });
  });

  test("a note on a card with an arrow to another column stays on that card", () => {
    const board = parseKanbanBoard({
      template: "kanban",
      title: "Notes and arrows",
      columns: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
      cards: [
        { id: "x", column: "a", text: "X" },
        { id: "y", column: "a", text: "Y" },
        { id: "z", column: "b", text: "Z" },
      ],
      links: [{ from: "x", to: "z" }],
      notes: [{ text: "why x", near: "x" }],
    });
    expect(changesOf(draftKanban(board), board).changes).toEqual([]);
  });
});

describe("columns", () => {
  test("renaming a frame renames its column", () => {
    const scene = draftCopy();
    find(scene, elementIds.column("wed")).name = "Wednesday";
    expect(changesOf(scene).changes).toEqual([{ type: "column-renamed", column: "wed", from: "Wed", to: "Wednesday" }]);
  });

  test("a frame a person added is a new column", () => {
    const scene = draftCopy();
    scene.elements.push({ ...find(scene, elementIds.column("wed")), id: "f-new", x: 3 * COLUMN_STEP, name: "Thu", customData: undefined });
    const { board, changes } = changesOf(scene);
    const thu = `thu-${shapeCode("f-new")}`;
    expect(changes).toEqual([{ type: "column-added", column: thu, label: "Thu" }]);
    expect(board.columns.map((c) => c.id)).toEqual(["mon", "tue", "wed", thu]);
    expect(() => parseKanbanBoard(board)).not.toThrow();
  });

  test("a new frame named like an existing column doesn't take that column's id", () => {
    const scene = draftCopy();
    scene.elements.push({ ...find(scene, elementIds.column("wed")), id: "f-new", x: -COLUMN_STEP, name: "Wed", customData: undefined });
    const { board, changes } = changesOf(scene);
    const added = `wed-${shapeCode("f-new")}`;
    expect(board.columns.map((c) => c.id)).toEqual([added, "mon", "tue", "wed"]);
    expect(changes).toContainEqual({ type: "column-added", column: added, label: "Wed" });
    expect(changes.filter((c) => c.type === "card-moved")).toEqual([]);
  });
});

test("every change reads as a plain sentence", () => {
  const scene = draftCopy();
  dragCard(scene, "clean-flat", COLUMN_STEP, 0, "wed");
  const { board, changes } = changesOf(scene);
  expect(describeChange(changes[0], board, sampleBoard())).toBe('Moved "Clean the old flat" from Tue / Home to Wed / Home.');
});

test("refuses files that aren't kanban drawings", () => {
  expect(() => readKanban({ hello: 1 })).toThrow(BoardFileError);
  expect(() => readKanban({ type: "excalidraw", elements: [] })).toThrow("no frames");
});

test("words with spaces at either end read back unchanged after drafting", () => {
  const board = parseKanbanBoard({
    template: "kanban",
    title: " Spaced ",
    columns: [{ id: "a", label: " A " }],
    cards: [{ id: "p", column: "a", text: "  padded  " }],
    notes: [{ text: " spaced note ", near: "p" }],
  });
  expect(board.cards[0].text).toBe("padded");
  expect(readKanban(draftKanban(board), board).changes).toEqual([]);
  expect(() => parseKanbanBoard({ ...board, cards: [{ id: "p", column: "a", text: "   " }] })).toThrow(BoardFileError);
});
