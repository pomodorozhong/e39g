import { describe, expect, test } from "vitest";
import { rectangle, text } from "../excalidraw/elements.js";
import { elementIds } from "./draft.js";
import { draftCopy, sampleBoard } from "./fixtures.js";
import { addedId, shapeCode, slug, uniqueId } from "./ids.js";
import { readKanban } from "./read.js";
import type { ExScene } from "../excalidraw/elements.js";

const COLUMN_STEP = 340;

/** A card the way a person adds one in any Excalidraw editor: a shape with words, no e39g data. */
function personCard(id: string, words: string, x: number, y: number, frameId: string | null) {
  const box = rectangle(id, x, y, 260, 64);
  box.frameId = frameId;
  box.boundElements = [{ type: "text", id: `${id}-t` }];
  const label = text(`${id}-t`, x + 20, y + 20, words, { containerId: id });
  label.frameId = frameId;
  return [box, label];
}

const reword = (scene: ExScene, textId: string, words: string) => {
  const label = scene.elements.find((e) => e.id === textId)!;
  label.text = label.originalText = words;
};

test("slug and uniqueId make readable ids that don't clash", () => {
  expect(slug("Fix the login!", "card")).toBe("fix-the-login");
  expect(slug("…", "card")).toBe("card");
  const taken = new Set(["a"]);
  expect(uniqueId("a", taken)).toBe("a-2");
  expect(uniqueId("a", taken)).toBe("a-3");
});

test("a shape's code is six lowercase letters or digits, the same every time, and differs between shapes", () => {
  const code = shapeCode("Xk3fP9aQ2mN8vB1cD4eF7");
  expect(code).toMatch(/^[a-z0-9]{6}$/);
  expect(shapeCode("Xk3fP9aQ2mN8vB1cD4eF7")).toBe(code);
  expect(shapeCode("Xk3fP9aQ2mN8vB1cD4eF8")).not.toBe(code);
});

test("an added id is the words plus the shape's code, or the board file's id with that code", () => {
  const code = shapeCode("abc");
  expect(addedId("Buy milk", "card", "abc", [], new Set())).toBe(`buy-milk-${code}`);
  expect(addedId("Buy oat milk", "card", "abc", ["x", `buy-milk-${code}`], new Set())).toBe(`buy-milk-${code}`);
  expect(addedId("Buy milk", "card", "abc", [`buy-milk-${code}`], new Set([`buy-milk-${code}`]))).toBe(`buy-milk-${code}-2`);
});

describe("cards a person added, in any editor", () => {
  const added = `fix-login-${shapeCode("abc")}`;

  function readTwice(change: (scene: ExScene) => void) {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Fix login", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const first = readKanban(scene, sampleBoard());
    change(scene);
    return { first, second: readKanban(scene, first.board) };
  }

  test("get an id from their words and their shape", () => {
    const { first } = readTwice(() => {});
    expect(first.changes).toContainEqual({ type: "card-added", card: added, text: "Fix login", column: "tue", lane: "work" });
  });

  test("keep their id when reworded and moved, so it reads as an edit and a move", () => {
    const { second } = readTwice((scene) => {
      reword(scene, "abc-t", "Fix the login");
      for (const e of scene.elements)
        if (e.id === "abc" || e.id === "abc-t") {
          e.x += COLUMN_STEP;
          e.frameId = elementIds.column("wed");
        }
    });
    expect(second.changes).toEqual([
      { type: "card-moved", card: added, text: "Fix the login", from: { column: "tue", lane: "work" }, to: { column: "wed", lane: "work" } },
      { type: "card-edited", card: added, from: "Fix login", to: "Fix the login" },
    ]);
  });

  test("keep the data the agent gave them after a reword", () => {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Fix login", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const board = readKanban(scene, sampleBoard()).board;
    board.cards.find((c) => c.id === added)!.data = { issue: 42 };
    reword(scene, "abc-t", "Fix the login");
    expect(readKanban(scene, board).board.cards.find((c) => c.id === added)?.data).toEqual({ issue: 42 });
  });

  test("written again after the first was deleted, are a new card without the old one's data", () => {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Buy milk", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const board = readKanban(scene, sampleBoard()).board;
    const old = `buy-milk-${shapeCode("abc")}`;
    board.cards.find((c) => c.id === old)!.data = { issue: 1 };
    scene.elements = scene.elements.filter((e) => e.id !== "abc" && e.id !== "abc-t");
    scene.elements.push(...personCard("def", "Buy milk", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const { board: after, changes } = readKanban(scene, board);
    const fresh = `buy-milk-${shapeCode("def")}`;
    expect(changes).toContainEqual({ type: "card-removed", card: old, text: "Buy milk" });
    expect(changes).toContainEqual({ type: "card-added", card: fresh, text: "Buy milk", column: "tue", lane: "work" });
    expect(after.cards.find((c) => c.id === fresh)?.data).toBeUndefined();
  });
});

test("a column a person added keeps its id when renamed", () => {
  const scene = draftCopy();
  const wed = scene.elements.find((e) => e.id === elementIds.column("wed"))!;
  scene.elements.push({ ...wed, id: "f-new", x: 3 * COLUMN_STEP, name: "Thu", customData: undefined });
  const first = readKanban(scene, sampleBoard());
  const thu = `thu-${shapeCode("f-new")}`;
  expect(first.changes).toEqual([{ type: "column-added", column: thu, label: "Thu" }]);
  scene.elements.find((e) => e.id === "f-new")!.name = "Thursday";
  expect(readKanban(scene, first.board).changes).toEqual([{ type: "column-renamed", column: thu, from: "Thu", to: "Thursday" }]);
});
