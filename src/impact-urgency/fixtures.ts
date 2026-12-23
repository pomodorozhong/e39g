import { readFileSync } from "node:fs";
import { parseImpactUrgencyBoard, type ImpactUrgencyBoard } from "./schema.js";

/** The published example, used across tests, without its `$schema` line: `read` doesn't return one. */
export function sampleBoard(): ImpactUrgencyBoard {
  const { $schema: _, ...board } = parseImpactUrgencyBoard(JSON.parse(readFileSync("examples/priorities.json", "utf8")));
  return board;
}

/** The example with its tasks in two colour groups, and one task in none. */
export function groupedBoard(): ImpactUrgencyBoard {
  const shop = new Set(["permit", "oven", "sign", "playlist", "van"]);
  const { tasks, ...board } = sampleBoard();
  return {
    ...board,
    groups: [
      { id: "shop", label: "Shop" },
      { id: "sales", label: "Sales", color: "green" },
    ],
    tasks: tasks.map((t) => (t.id === "hire" ? t : { ...t, group: shop.has(t.id) ? "shop" : "sales" })),
  };
}
