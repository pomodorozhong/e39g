import { parseGanttBoard, type GanttBoard } from "./schema.js";

/**
 * A small made-up plan used across tests, made on a Friday evening. "You" work a few hours a day,
 * agents one task at a time by day, and the oven on its own at any hour.
 */
export function sampleBoard(): GanttBoard {
  return parseGanttBoard({
    template: "gantt",
    title: "Open the bakery",
    now: "2026-12-18T19:00",
    groups: {
      owner: [
        { id: "you", label: "You" },
        { id: "agent", label: "Agents" },
        { id: "oven", label: "Oven" },
      ],
      room: [{ id: "shop", label: "Shop floor" }],
    },
    calendar: {
      you: { weekdays: [["19:00", "22:00"]], weekends: [["10:00", "12:30"], ["14:00", "18:00"]] },
      agent: { every: [["08:00", "24:00"]] },
      oven: { every: [["00:00", "24:00"]], parallel: true },
    },
    tasks: [
      { id: "permit", groups: { owner: "agent" }, text: "File the permit", estimate: "1h", status: "done", finished: "2026-12-18T17:00", blocks: ["menu"] },
      { id: "menu", groups: { owner: "you", room: "shop" }, text: "Write the menu", estimate: "45m", blocks: ["print", "dough", "open"] },
      { id: "print", groups: { owner: "agent" }, text: "Print the menu", estimate: "30m", blocks: ["open"], data: { copies: 40 } },
      { id: "dough", groups: { owner: "you" }, text: "Make the dough", estimate: "1h", blocks: ["bake"] },
      { id: "bake", groups: { owner: "oven" }, text: "Bake test loaves", estimate: "4h", blocks: ["taste"] },
      { id: "taste", groups: { owner: "you" }, text: "Pick the best loaf", estimate: "15m", kind: "decision", blocks: ["open"] },
      { id: "open", groups: { owner: "you" }, text: "Open the doors", estimate: "30m", kind: "goal" },
      { id: "shelves", groups: { owner: "you" }, text: "Paint the shelves", estimate: "4h", status: "doing", split: true, filler: true },
    ],
    notes: [{ near: "bake", text: "Runs overnight" }, { text: "Ask about parking" }],
  });
}
