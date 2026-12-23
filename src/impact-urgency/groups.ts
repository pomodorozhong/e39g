import { cardColorOf } from "../kanban/palette.js";
import { GROUP_COLORS, type GroupColor, type ImpactUrgencyBoard, type ImpactUrgencyGroup } from "./schema.js";

/** How a group's dots look: a pale fill, and a dark ink of the same colour for the words on it. */
export const GROUP_LOOKS: Record<GroupColor, { fill: string; ink: string }> = {
  blue: { fill: "#d6e6fb", ink: "#1b549f" },
  purple: { fill: "#e6dbf8", ink: "#5e35a3" },
  orange: { fill: "#fcdfd5", ink: "#a63f1c" },
  green: { fill: "#cdeedf", ink: "#0f6644" },
  yellow: { fill: "#fbeab8", ink: "#775500" },
  red: { fill: "#f9c2cf", ink: "#96173a" },
};
/** A task in no group, on a board that has groups. */
export const NO_GROUP_LOOK = { fill: "#e9ecef", ink: "#495057" } as const;

/** Each group's colour by its id: the one the board file gives it, or else the next one no group uses. */
export function groupColors(groups: ImpactUrgencyGroup[]): Map<string, GroupColor> {
  const free = GROUP_COLORS.filter((c) => !groups.some((g) => g.color === c));
  return new Map(groups.map((g) => [g.id, g.color ?? free.shift()!]));
}

/** Whether a board is drawn with colour groups. Without any, it keeps the black and grey look. */
export const hasGroups = (board: Pick<ImpactUrgencyBoard, "groups">) => Boolean(board.groups?.length);

/**
 * The group a fill means: its id, null for grey (in no group), or undefined when the fill names no
 * group, such as a see-through one or a colour no group on this board has.
 */
export function groupOfFill(fill: unknown, groups: ImpactUrgencyGroup[]): string | null | undefined {
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(fill ?? ""))) return undefined;
  const color = cardColorOf(fill);
  if (color === "grey") return null;
  return [...groupColors(groups)].find(([, c]) => c === color)?.[0];
}
