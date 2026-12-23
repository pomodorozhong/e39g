import { readFileSync } from "node:fs";
import { parseImpactUrgencyBoard, type ImpactUrgencyBoard } from "./schema.js";

/** The published example, used across tests, without its `$schema` line: `read` doesn't return one. */
export function sampleBoard(): ImpactUrgencyBoard {
  const { $schema: _, ...board } = parseImpactUrgencyBoard(JSON.parse(readFileSync("examples/priorities.json", "utf8")));
  return board;
}
