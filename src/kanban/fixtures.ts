import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { draftKanban, elementIds } from "./draft.js";
import { parseKanbanBoard, type KanbanBoard } from "./schema.js";

/** A small made-up board used across tests. */
export function sampleBoard(): KanbanBoard {
  return parseKanbanBoard({
    template: "kanban",
    title: "Week of the move",
    columns: [
      { id: "mon", label: "Mon" },
      { id: "tue", label: "Tue" },
      { id: "wed", label: "Wed" },
    ],
    lanes: [
      { id: "home", label: "Home" },
      { id: "work", label: "Work" },
    ],
    cards: [
      { id: "pack-books", column: "mon", lane: "home", text: "Pack the books", data: { boxes: 4 } },
      { id: "book-van", column: "mon", lane: "home", text: "Book the van" },
      { id: "send-report", column: "mon", lane: "work", text: "Send the monthly report" },
      { id: "clean-flat", column: "tue", lane: "home", text: "Clean the old flat" },
      { id: "hand-keys", column: "wed", lane: "home", text: "Hand over the keys" },
    ],
    links: [{ from: "hand-keys", to: "clean-flat", label: "waits on" }],
    notes: [{ text: "Ask about parking", near: "book-van" }, { text: "Whole week is tight" }],
  });
}

/** A deep copy of a drafted drawing, to edit like a person would. */
export function draftCopy(board = sampleBoard()): ExScene {
  return structuredClone(draftKanban(board));
}

export function find(scene: ExScene, id: string): ExElement {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) throw new Error(`no element ${id}`);
  return el;
}

/** Drag a card (and its words) by dx, dy, and set the frame Excalidraw would give it. */
export function dragCard(scene: ExScene, cardId: string, dx: number, dy: number, toColumn?: string) {
  for (const id of [elementIds.card(cardId), elementIds.cardText(cardId)]) {
    const el = find(scene, id);
    el.x += dx;
    el.y += dy;
    if (toColumn !== undefined) el.frameId = toColumn ? elementIds.column(toColumn) : null;
  }
}

/** Delete an element the way Excalidraw saves it: left out of the file. */
export function remove(scene: ExScene, ...ids: string[]) {
  scene.elements = scene.elements.filter((e) => !ids.includes(e.id));
}
