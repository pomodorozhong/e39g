// @vitest-environment jsdom
import { beforeAll, describe, expect, test } from "vitest";
import { draftKanban, elementIds } from "./draft.js";
import { find, sampleBoard } from "./fixtures.js";
import { parseKanbanBoard } from "./schema.js";

describe("draftKanban", () => {
  const scene = draftKanban(sampleBoard());

  test("gives the same file every time", () => {
    expect(JSON.stringify(draftKanban(sampleBoard()))).toBe(JSON.stringify(scene));
  });

  test("draws each column as a named frame and each card inside it", () => {
    const tue = find(scene, elementIds.column("tue"));
    expect(tue.type).toBe("frame");
    expect(tue.name).toBe("Tue");
    const card = find(scene, elementIds.card("clean-flat"));
    expect(card.frameId).toBe(tue.id);
    expect(card.customData).toEqual({ e39g: { kind: "card", id: "clean-flat" } });
    expect(find(scene, elementIds.card("pack-books")).customData).toEqual({ e39g: { kind: "card", id: "pack-books", data: { boxes: 4 } } });
  });

  test("binds each card's words to it", () => {
    const card = find(scene, elementIds.card("book-van"));
    const words = find(scene, elementIds.cardText("book-van"));
    expect(card.boundElements).toContainEqual({ type: "text", id: words.id });
    expect(words.containerId).toBe(card.id);
    expect(words.originalText).toBe("Book the van");
  });

  test("locks the lanes so dragging cards can't move them", () => {
    expect(find(scene, elementIds.lane("home")).locked).toBe(true);
    expect(find(scene, elementIds.laneLabel("home")).locked).toBe(true);
  });

  test("attaches link arrows to both cards", () => {
    const a = scene.elements.find((e) => e.type === "arrow")!;
    expect(a.startBinding?.elementId).toBe(elementIds.card("hand-keys"));
    expect(a.endBinding?.elementId).toBe(elementIds.card("clean-flat"));
    expect(find(scene, elementIds.card("hand-keys")).boundElements).toContainEqual({ type: "arrow", id: a.id });
  });

  test("uses the normal font unless the board file picks another", () => {
    const families = (sc: typeof scene) => new Set(sc.elements.filter((e) => e.type === "text").map((e) => e.fontFamily));
    expect(families(scene)).toEqual(new Set([6]));
    expect(scene.appState.currentItemFontFamily).toBe(6);
    const hand = draftKanban({ ...sampleBoard(), font: "hand-drawn" });
    expect(families(hand)).toEqual(new Set([5]));
    expect(hand.appState.currentItemFontFamily).toBe(5);
  });

  test("draws clean lines, not hand-drawn ones, and starts new shapes that way", () => {
    expect(new Set(scene.elements.map((e) => e.roughness))).toEqual(new Set([0]));
    expect(scene.appState.currentItemRoughness).toBe(0);
  });

  test("gives every arrow its own point on a card, keeping the middle for an arrow in the same column", () => {
    const board = parseKanbanBoard({
      template: "kanban",
      title: "Garden",
      columns: [{ id: "now", label: "Now" }, { id: "soon", label: "Soon" }, { id: "later", label: "Later" }],
      cards: [
        { id: "buy-seeds", column: "now", text: "Buy seeds" },
        { id: "dig-bed", column: "soon", text: "Dig the bed" },
        { id: "sow", column: "soon", text: "Sow the seeds" },
        { id: "water", column: "later", text: "Water them" },
        { id: "fence", column: "now", text: "Mend the fence" },
      ],
      links: [
        { from: "buy-seeds", to: "dig-bed" },
        { from: "dig-bed", to: "sow" },
        { from: "dig-bed", to: "water" },
        { from: "fence", to: "dig-bed" },
      ],
    });
    const drawn = draftKanban(board);
    const ends = [0, 1, 2, 3].flatMap((i) => {
      const a = find(drawn, elementIds.link(i));
      const last = a.points![a.points!.length - 1];
      return [
        { card: a.startBinding!.elementId, x: Math.round(a.x), y: Math.round(a.y) },
        { card: a.endBinding!.elementId, x: Math.round(a.x + last[0]), y: Math.round(a.y + last[1]) },
      ];
    });
    const onDig = ends.filter((e) => e.card === elementIds.card("dig-bed"));
    expect(onDig).toHaveLength(4);
    expect(new Set(onDig.map((e) => `${e.x},${e.y}`)).size).toBe(4);
    const dig = find(drawn, elementIds.card("dig-bed"));
    const middle = dig.x + dig.width / 2;
    // The arrow down to "Sow" keeps the middle; arrows from the left column come in left of it, the one to the right column leaves right of it.
    const across = (i: number) => find(drawn, elementIds.link(i));
    expect(across(1).x).toBeCloseTo(middle);
    expect(across(0).x + across(0).points![3][0]).toBeLessThan(middle);
    expect(across(3).x + across(3).points![3][0]).toBeLessThan(middle);
    expect(across(2).x).toBeGreaterThan(middle);
    // The two arrows coming in from the left don't run along the same line.
    const run = (i: number) => ({ y: across(i).y + across(i).points![1][1] });
    expect(run(0).y).not.toBe(run(3).y);
    expect(JSON.stringify(draftKanban(board))).toBe(JSON.stringify(drawn));
  });

  test("runs an elbow arrow between columns under both cards, with its label in the room left there", () => {
    const a = find(scene, elementIds.link(0));
    const from = find(scene, elementIds.card("hand-keys"));
    const to = find(scene, elementIds.card("clean-flat"));
    const lowest = Math.max(from.y + from.height, to.y + to.height);
    expect(a.elbowed).toBe(true);
    expect(a.endArrowhead).toBe("triangle");
    expect(a.points).toHaveLength(4);
    expect(a.y + a.points![1][1]).toBeGreaterThan(lowest);
    expect(a.points![1][1]).toBe(a.points![2][1]);
    const label = find(scene, elementIds.linkLabel(0));
    expect(label.y).toBeGreaterThan(lowest);
    expect(label.x).toBeLessThan(from.x);
    expect(label.x + label.width).toBeGreaterThan(to.x + to.width);
  });

  test("draws cards as grey sticky notes unless the board file gives a colour", () => {
    expect(find(scene, elementIds.card("book-van")).backgroundColor).toBe("#ced4da");
    expect(find(scene, elementIds.card("book-van")).strokeColor).toBe("transparent");
    const board = sampleBoard();
    board.cards[1].color = "red";
    expect(find(draftKanban(board), elementIds.card("book-van")).backgroundColor).toBe("#ffc9c9");
  });

  test("marks where one lane ends and the next begins with a locked dashed line", () => {
    const divider = find(scene, elementIds.laneDivider("work"));
    expect(divider.type).toBe("line");
    expect(divider.strokeStyle).toBe("dashed");
    expect(divider.locked).toBe(true);
    expect(divider.y).toBe(find(scene, elementIds.lane("work")).y);
    expect(scene.elements.some((e) => e.id === elementIds.laneDivider("home"))).toBe(false);
  });

  test("puts later cards in a cell below earlier ones", () => {
    expect(find(scene, elementIds.card("book-van")).y).toBeGreaterThan(find(scene, elementIds.card("pack-books")).y);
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

  test("loads a drafted board without losing e39g's data", () => {
    const scene = draftKanban(sampleBoard());
    const restored = excalidraw.restoreElements(scene.elements as any, null) as any[];
    expect(restored).toHaveLength(scene.elements.length);
    for (const el of scene.elements) {
      const r = restored.find((x) => x.id === el.id);
      expect(r, el.id).toBeDefined();
      expect(r.customData ?? null).toEqual(el.customData ?? null);
      expect(r.frameId ?? null).toBe(el.frameId ?? null);
    }
    const arrow = restored.find((x) => x.type === "arrow");
    expect(arrow.startBinding.elementId).toBe(elementIds.card("hand-keys"));
  });

  test("gives every element its own id, even for board ids that look like each other's suffixes", () => {
    const scene = draftKanban({
      template: "kanban",
      title: "Lookalikes",
      columns: [{ id: "todo", label: "To do" }],
      lanes: [
        { id: "x", label: "X" },
        { id: "x-label", label: "X label" },
        { id: "x-divider", label: "X divider" },
      ],
      cards: [
        { id: "alt", column: "todo", lane: "x", text: "Alt" },
        { id: "alt-text", column: "todo", lane: "x", text: "Alt text" },
      ],
    });
    const ids = scene.elements.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const restored = excalidraw.restoreElements(scene.elements as any, null) as any[];
    expect(restored.map((e) => e.id)).toEqual(ids);
  });

  test("survives being saved again by Excalidraw", () => {
    const scene = draftKanban(sampleBoard());
    const restored = excalidraw.restoreElements(scene.elements as any, null);
    const saved = JSON.parse(excalidraw.serializeAsJSON(restored, {}, {}, "local"));
    const card = saved.elements.find((e: any) => e.id === elementIds.card("pack-books"));
    expect(card.customData).toEqual({ e39g: { kind: "card", id: "pack-books", data: { boxes: 4 } } });
    expect(card.frameId).toBe(elementIds.column("mon"));
  });
});
