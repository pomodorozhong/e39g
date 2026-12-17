import { describe, expect, test } from "vitest";
import { elementIds } from "./draft.js";
import { draftCopy, find, sampleBoard } from "./fixtures.js";
import { slug, tagNewElements, uniqueId } from "./ids.js";
import { readKanban } from "./read.js";
import { rectangle, text } from "../excalidraw/elements.js";

const COLUMN_STEP = 340;

function personCard(id: string, words: string, x: number, y: number, frameId: string | null) {
  const box = rectangle(id, x, y, 260, 64);
  box.frameId = frameId;
  box.boundElements = [{ type: "text", id: `${id}-t` }];
  const label = text(`${id}-t`, x + 20, y + 20, words, { containerId: id });
  label.frameId = frameId;
  return [box, label];
}

test("slug and uniqueId make readable ids that don't clash", () => {
  expect(slug("Fix the login!", "card")).toBe("fix-the-login");
  expect(slug("…", "card")).toBe("card");
  const taken = new Set(["a"]);
  expect(uniqueId("a", taken)).toBe("a-2");
  expect(uniqueId("a", taken)).toBe("a-3");
});

describe("tagNewElements", () => {
  test("leaves a drafted drawing alone", () => {
    expect(tagNewElements(draftCopy().elements)).toBeNull();
  });

  test("tags a card a person added with an id from its words", () => {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Buy tape", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const tagged = tagNewElements(scene.elements)!;
    expect(tagged.find((e) => e.id === "abc")?.customData).toEqual({ e39g: { kind: "card", id: "buy-tape" } });
    expect(tagged.find((e) => e.id === "abc")?.version).toBe(2);
    expect(tagNewElements(tagged)).toBeNull();
  });

  test("waits while the card's words are still being typed, and skips shapes without words", () => {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Buy t", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    scene.elements.push(rectangle("empty", 0, 900, 100, 100));
    expect(tagNewElements(scene.elements, new Set(["abc-t"]))).toBeNull();
  });

  test("gives a copied card its own id, without the original's data", () => {
    const scene = draftCopy();
    const copy = { ...structuredClone(find(scene, elementIds.card("pack-books"))), id: "copy1", boundElements: [{ type: "text" as const, id: "copy1-t" }] };
    const copyText = { ...structuredClone(find(scene, elementIds.cardText("pack-books"))), id: "copy1-t", containerId: "copy1" };
    scene.elements.unshift(copy, copyText); // even when the copy comes first
    const tagged = tagNewElements(scene.elements)!;
    expect(tagged.find((e) => e.id === "copy1")?.customData).toEqual({ e39g: { kind: "card", id: "pack-the-books" } });
    expect(tagged.find((e) => e.id === elementIds.card("pack-books"))?.customData).toEqual({ e39g: { kind: "card", id: "pack-books", data: { boxes: 4 } } });
  });

  test("doesn't reuse the id of a card deleted this session", () => {
    const scene = draftCopy();
    for (const e of scene.elements) if (e.id === elementIds.card("book-van") || e.id === elementIds.cardText("book-van")) e.isDeleted = true;
    scene.elements.push(...personCard("abc", "Book van", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    const tagged = tagNewElements(scene.elements)!;
    expect(tagged.find((e) => e.id === "abc")?.customData).toEqual({ e39g: { kind: "card", id: "book-van-2" } });
  });

  test("tags a frame a person added as a column", () => {
    const scene = draftCopy();
    scene.elements.push({ ...find(scene, elementIds.column("wed")), id: "f-new", x: 3 * COLUMN_STEP, name: "Thu", customData: undefined });
    expect(tagNewElements(scene.elements)!.find((e) => e.id === "f-new")?.customData).toEqual({ e39g: { kind: "column", id: "thu" } });
  });

  test("once tagged, an added card that is reworded and moved reads as moved and edited", () => {
    const scene = draftCopy();
    scene.elements.push(...personCard("abc", "Fix login", COLUMN_STEP + 20, 300, elementIds.column("tue")));
    scene.elements = tagNewElements(scene.elements)!;
    const first = readKanban(scene, sampleBoard());
    expect(first.changes).toContainEqual(expect.objectContaining({ type: "card-added", card: "fix-login" }));

    const label = scene.elements.find((e) => e.id === "abc-t")!;
    label.text = label.originalText = "Fix the login";
    for (const e of scene.elements)
      if (e.id === "abc" || e.id === "abc-t") {
        e.x += COLUMN_STEP;
        e.frameId = elementIds.column("wed");
      }
    expect(readKanban(scene, first.board).changes).toEqual([
      { type: "card-moved", card: "fix-login", text: "Fix the login", from: { column: "tue", lane: "work" }, to: { column: "wed", lane: "work" } },
      { type: "card-edited", card: "fix-login", from: "Fix login", to: "Fix the login" },
    ]);
  });
});
