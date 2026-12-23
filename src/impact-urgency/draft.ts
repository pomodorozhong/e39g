import {
  DEFAULT_FONT,
  estimateTextWidth,
  FONT_SIZE,
  line,
  rectangle,
  scene,
  SMALL_FONT_SIZE,
  text,
  textHeight,
  wrapText,
  type ExElement,
  type ExScene,
  type FontName,
} from "../excalidraw/elements.js";
import { GROUP_LOOKS, groupColors, hasGroups, NO_GROUP_LOOK } from "./groups.js";
import { inOrder, ZONES, zoneOf, type Zone } from "./order.js";
import { AXIS_WORDS, DEFAULT_EFFORT, DEFAULT_STOP_LABEL, EFFORTS, type Effort, type GroupColor, type ImpactUrgencyBoard, type ImpactUrgencyTask } from "./schema.js";

export const LAYOUT = {
  /** Where the board's top left corner sits, and its size: 0 to 100 of urgency across, of impact upwards. */
  x: 0,
  y: 90,
  width: 1020,
  height: 860,
  /** Space between the board and the ordered list, and the list's own width. */
  listGap: 90,
  listWidth: 400,
  listNumberWidth: 42,
  rowGap: 29,
  /** The least space between two dots; dots that would sit closer are moved apart. */
  dotGap: 6,
  labelWidth: 170,
  labelGap: 8,
  /** How close (in canvas units) a free text must be to a task to count as its note. */
  noteDistance: 120,
} as const;

/** The key to the groups: rows between the title and the board. Each row after the first moves the board down. */
const GROUP_KEY = { y: 50, rowHeight: 26, radius: 9, gap: 24 } as const;
/** Half the width of the circle behind a number in the list, on a board with groups. */
const LIST_DOT_RADIUS = 16;

/** Half a dot's width, for each effort. */
export const RADIUS: Record<Effort, number> = { hour: 15, day: 22, weeks: 33 };
const EFFORT_WORDS: Record<Effort, string> = { hour: "an hour", day: "a day", weeks: "weeks" };
const LABEL_SIZE = 18;
const ZONE_SIZE = 40;

/** Black above the stop line, grey below it. */
export const FILLS = { above: "#1e1e1e", below: "#ced4da" } as const;
const INK = "#1e1e1e";
const GREY = "#868e96";
const PALE = "#ced4da";
const STOP_RED = "#e03131";

/** The ids e39g gives the elements it draws, so they can be found again. Board ids can't contain ":", so these never collide. */
export const elementIds = {
  title: "e39g:title",
  zone: (zone: Zone) => `e39g:zone:${zone}`,
  middle: (axis: Axis) => `e39g:middle:${axis}`,
  axis: (axis: Axis) => `e39g:axis:${axis}`,
  axisName: (axis: Axis) => `e39g:axis-name:${axis}`,
  axisEnd: (axis: Axis, end: End) => `e39g:axis-end:${axis}:${end}`,
  groupDot: (id: string) => `e39g:group-dot:${id}`,
  groupLabel: (id: string) => `e39g:group-label:${id}`,
  legend: (part: string) => `e39g:legend:${part}`,
  task: (id: string) => `e39g:task:${id}`,
  taskNumber: (id: string) => `e39g:task-number:${id}`,
  taskText: (id: string) => `e39g:task-text:${id}`,
  taskGroup: (id: string) => `e39g:task-group:${id}`,
  listTitle: "e39g:list-title",
  listDot: (id: string) => `e39g:list-dot:${id}`,
  listNumber: (id: string) => `e39g:list-number:${id}`,
  listText: (id: string) => `e39g:list-text:${id}`,
  stop: "e39g:stop",
  stopLabel: "e39g:stop-label",
  stopGroup: "e39g:stop-group",
  note: (i: number) => `e39g:note:${i}`,
};

export type Axis = "impact" | "urgency";
export type End = "low" | "high";

/** How the draft drew a task, kept on its dot so `read` can tell what the person changed. Places are measured from the board's top left corner. */
export interface DrawnTask {
  x: number;
  y: number;
  radius: number;
  impact: number;
  urgency: number;
  number: number;
  fill: string;
  group?: string;
}

/** Data e39g keeps on each element it draws, under customData.e39g. */
export type ImpactUrgencyE39gData =
  | { kind: "title"; template: "impact-urgency"; font?: FontName }
  | { kind: "zone" | "axis" | "legend" | "list" }
  | { kind: "group"; id: string; label: string; color: GroupColor }
  | { kind: "middle"; axis: Axis }
  | { kind: "axis-end"; axis: Axis; end: End }
  | { kind: "task"; id: string; data?: Record<string, unknown>; drawn: DrawnTask }
  | { kind: "task-number"; task: string }
  | { kind: "task-text"; task: string }
  | { kind: "list-number" }
  | { kind: "stop"; after: number }
  | { kind: "stop-label" }
  | { kind: "note"; near?: string };

const tag = (data: ImpactUrgencyE39gData) => ({ e39g: data });

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

const effortOf = (t: ImpactUrgencyTask) => t.effort ?? DEFAULT_EFFORT;

/** Where a pair of scores sits, measured from the board's top left corner. */
export const spotOf = (t: { impact: number; urgency: number }) => ({ x: (t.urgency / 100) * LAYOUT.width, y: ((100 - t.impact) / 100) * LAYOUT.height });

/**
 * A place for every dot, first tasks first. A dot sits exactly on its scores unless that would cover
 * another one; then it takes the nearest free place in the same zone.
 */
function placeDots(ordered: ImpactUrgencyTask[]): Map<string, { x: number; y: number; r: number }> {
  const placed = new Map<string, { x: number; y: number; r: number }>();
  const { width, height, dotGap } = LAYOUT;
  for (const t of ordered) {
    const r = RADIUS[effortOf(t)];
    const own = spotOf(t);
    const free = (p: { x: number; y: number }) => [...placed.values()].every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= r + q.r + dotGap);
    const fits = (p: { x: number; y: number }) =>
      p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height && zoneOf({ impact: 100 - (p.y / height) * 100, urgency: (p.x / width) * 100 }) === zoneOf(t) && free(p);
    let spot = own;
    if (!free(own))
      search: for (let d = 8; d <= 400; d += 8)
        for (let k = 0; k < 16; k++) {
          const a = (k * Math.PI) / 8;
          const p = { x: Math.round(own.x + d * Math.cos(a)), y: Math.round(own.y + d * Math.sin(a)) };
          if (fits(p)) {
            spot = p;
            break search;
          }
        }
    placed.set(t.id, { ...spot, r });
  }
  return placed;
}

/** Turn an impact and urgency board file into an Excalidraw drawing. */
export function draftImpactUrgency(board: ImpactUrgencyBoard): ExScene {
  const font = board.font ?? DEFAULT_FONT;
  const elements: ExElement[] = [];
  const widthOf = (t: string, size: number) => estimateTextWidth(t, size, font);

  // With groups, dots take their group's colour on both sides of the stop line. The shape of the board stays the same.
  const grouped = hasGroups(board);
  const colors = groupColors(board.groups ?? []);
  const lookOf = (t: ImpactUrgencyTask, isAbove: boolean) => {
    if (grouped) return { ...(t.group ? GROUP_LOOKS[colors.get(t.group)!] : NO_GROUP_LOOK), words: INK };
    return isAbove ? { fill: FILLS.above, ink: "#ffffff", words: INK } : { fill: FILLS.below, ink: INK, words: GREY };
  };
  // Rows of the key end before the largest dot of the key to the sizes, which hangs down beside them.
  const keyWidth = LAYOUT.width - 2 * RADIUS.weeks - widthOf(EFFORT_WORDS.weeks, SMALL_FONT_SIZE) - 50;
  let keyX = 0;
  let keyRow = 0;
  const key = (board.groups ?? []).map((group) => {
    const width = 2 * GROUP_KEY.radius + 6 + widthOf(group.label, SMALL_FONT_SIZE);
    if (keyX && keyX + width > keyWidth) {
      keyX = 0;
      keyRow++;
    }
    const spot = { group, x: LAYOUT.x + keyX, y: GROUP_KEY.y + keyRow * GROUP_KEY.rowHeight };
    keyX += width + GROUP_KEY.gap;
    return spot;
  });
  const L = { ...LAYOUT, y: LAYOUT.y + keyRow * GROUP_KEY.rowHeight };
  const right = L.x + L.width;
  const bottom = L.y + L.height;
  const midX = L.x + L.width / 2;
  const midY = L.y + L.height / 2;

  elements.push(text(elementIds.title, L.x, 0, board.title, { fontSize: 28, font, customData: tag({ kind: "title", template: "impact-urgency", ...(board.font ? { font: board.font } : {}) }) }));

  // What dot sizes mean, above the board's right end.
  const legend = { font, fontSize: SMALL_FONT_SIZE, color: GREY, locked: true, customData: tag({ kind: "legend" }) };
  const sizes = EFFORTS.map((e) => ({ e, r: RADIUS[e], w: widthOf(EFFORT_WORDS[e], SMALL_FONT_SIZE) }));
  const legendWords = "Dot size is effort:";
  let lx = right - sizes.reduce((s, z) => s + 2 * z.r + 8 + z.w + 16, 0) - widthOf(legendWords, SMALL_FONT_SIZE) - 8;
  // A long title pushes the legend right rather than running into it.
  lx = Math.max(lx, L.x + widthOf(board.title, 28) + 40);
  elements.push(text(elementIds.legend("words"), lx, 14, legendWords, legend));
  lx += widthOf(legendWords, SMALL_FONT_SIZE) + 8;
  for (const { e, r, w } of sizes) {
    elements.push({ ...rectangle(elementIds.legend(`${e}-dot`), lx, 24 - r, 2 * r, 2 * r, { fill: PALE, stroke: "transparent", locked: true, customData: legend.customData }), type: "ellipse" });
    elements.push(text(elementIds.legend(e), lx + 2 * r + 8, 14, EFFORT_WORDS[e], legend));
    lx += 2 * r + 8 + w + 16;
  }

  for (const { group, x, y } of key) {
    const color = colors.get(group.id)!;
    const { fill, ink } = GROUP_LOOKS[color];
    const r = GROUP_KEY.radius;
    elements.push(
      { ...rectangle(elementIds.groupDot(group.id), x, y + 10 - r, 2 * r, 2 * r, { fill, stroke: "transparent", locked: true, customData: tag({ kind: "group", id: group.id, label: group.label, color }) }), type: "ellipse" },
      text(elementIds.groupLabel(group.id), x + 2 * r + 6, y, group.label, { ...legend, color: ink }),
    );
  }

  // Zone words, large and pale, in the corners away from the first tasks.
  const zoneBoxes: Box[] = [];
  const zone = (z: Zone, alignRight: boolean, y: number) => {
    const w = widthOf(ZONES[z], ZONE_SIZE);
    const x = alignRight ? right - w : L.x + 20;
    zoneBoxes.push({ x, y, width: w, height: 50 });
    elements.push(text(elementIds.zone(z), x, y, ZONES[z], { fontSize: ZONE_SIZE, font, color: PALE, locked: true, customData: tag({ kind: "zone" }) }));
  };
  zone("schedule", false, L.y + 6);
  zone("do", true, midY - 62);
  zone("drop", false, bottom - 62);
  zone("hand", true, bottom - 62);

  // The middle lines. `read` measures the board from them.
  const upLine = (el: ExElement, dy: number): ExElement => ({ ...el, width: 0, height: Math.abs(dy), points: [[0, 0], [0, dy]] });
  const middle = (axis: Axis) => ({ color: PALE, dashed: true, locked: true, customData: tag({ kind: "middle", axis }) });
  elements.push(upLine(line(elementIds.middle("urgency"), midX, L.y, 0, middle("urgency")), L.height));
  elements.push(line(elementIds.middle("impact"), L.x, midY, L.width, middle("impact")));

  // The axes: a line with an arrowhead, its name in the middle, and plain words at each end.
  const axisLine = (el: ExElement): ExElement => ({ ...el, type: "arrow", endArrowhead: "triangle", strokeWidth: 2, elbowed: false });
  const axisOptions = { locked: true, customData: tag({ kind: "axis" }) };
  elements.push(axisLine(line(elementIds.axis("urgency"), L.x, bottom, L.width + 16, axisOptions)));
  elements.push(axisLine(upLine(line(elementIds.axis("impact"), L.x, bottom, 0, axisOptions), -L.height - 16)));
  /** Text turned to read upwards, centred on a point. */
  const upwards = (el: ExElement, cx: number, cy: number): ExElement => ({ ...el, x: cx - el.width / 2, y: cy - el.height / 2, angle: (Math.PI * 3) / 2 });
  const axisName = (axis: Axis, name: string) =>
    text(elementIds.axisName(axis), midX - widthOf(name, 24) / 2, bottom + 10, name, { fontSize: 24, font, align: "center", ...axisOptions });
  elements.push(axisName("urgency", "Urgency"), upwards(axisName("impact", "Impact"), L.x - 28, midY));
  for (const axis of ["urgency", "impact"] as const)
    for (const end of ["low", "high"] as const) {
      const words = board.axes?.[axis]?.[end] ?? AXIS_WORDS[axis][end];
      const w = widthOf(words, SMALL_FONT_SIZE);
      const el = text(elementIds.axisEnd(axis, end), end === "low" ? L.x : right - w, bottom + 14, words, { fontSize: SMALL_FONT_SIZE, font, color: GREY, customData: tag({ kind: "axis-end", axis, end }) });
      elements.push(axis === "urgency" ? (end === "high" ? { ...el, textAlign: "right" } : el) : upwards(el, L.x - 24, end === "low" ? bottom - w / 2 : L.y + w / 2));
    }

  // Dots, each with its place in the order inside and its words (then its notes) beside it, all one group.
  const ordered = inOrder(board.tasks);
  const above = board.stop ? board.stop.after : ordered.length;
  const spots = placeDots(ordered);
  const dotBoxes = new Map([...spots].map(([id, s]) => [id, { x: L.x + s.x - s.r, y: L.y + s.y - s.r, width: 2 * s.r, height: 2 * s.r }]));
  const notesNear = new Map<string, string[]>();
  for (const n of board.notes ?? []) if (n.near) notesNear.set(n.near, [...(notesNear.get(n.near) ?? []), n.text]);
  const labelBoxes: Box[] = [];
  let noteCount = 0;
  ordered.forEach((t, i) => {
    const dot = dotBoxes.get(t.id)!;
    const spot = spots.get(t.id)!;
    const cx = L.x + spot.x;
    const cy = L.y + spot.y;
    const isAbove = i < above;
    const { fill, ink, words: color } = lookOf(t, isAbove);
    const groupIds = [elementIds.taskGroup(t.id)];
    const drawn: DrawnTask = { x: spot.x, y: spot.y, radius: spot.r, impact: t.impact, urgency: t.urgency, number: i + 1, fill, ...(t.group ? { group: t.group } : {}) };
    const group: ExElement[] = [
      { ...rectangle(elementIds.task(t.id), dot.x, dot.y, dot.width, dot.height, { fill, stroke: "transparent", customData: tag({ kind: "task", id: t.id, ...(t.data ? { data: t.data } : {}), drawn }) }), type: "ellipse" },
      text(elementIds.taskNumber(t.id), dot.x, cy - 10, `${i + 1}`, { fontSize: SMALL_FONT_SIZE, font, width: dot.width, align: "center", color: ink, customData: tag({ kind: "task-number", task: t.id }) }),
    ];

    const parts = [
      { id: elementIds.taskText(t.id), words: t.text, size: LABEL_SIZE, color, data: { kind: "task-text", task: t.id } as ImpactUrgencyE39gData },
      ...(notesNear.get(t.id) ?? []).map((n) => ({ id: elementIds.note(noteCount++), words: n, size: SMALL_FONT_SIZE, color: GREY, data: { kind: "note", near: t.id } as ImpactUrgencyE39gData })),
    ].map((p) => {
      const wrapped = wrapText(p.words, L.labelWidth, p.size, font);
      return { ...p, wrapped, width: widthOf(wrapped, p.size), height: textHeight(wrapped, p.size) };
    });
    const width = Math.max(...parts.map((p) => p.width));
    const height = parts.reduce((s, p) => s + p.height, 0) + 4 * (parts.length - 1);

    // The words go on the side of the dot where they cover least.
    const sides = [
      { align: "left", x: dot.x + dot.width + L.labelGap, y: cy - height / 2 },
      { align: "right", x: dot.x - L.labelGap - width, y: cy - height / 2 },
      { align: "center", x: cx - width / 2, y: dot.y + dot.height + 4 },
      { align: "center", x: cx - width / 2, y: dot.y - 4 - height },
    ].map((s, k) => {
      const box: Box = { x: s.x, y: s.y, width, height };
      const inside = overlap(box, { x: L.x, y: L.y, width: L.width, height: L.height });
      let cost = k * 60 + 2 * (width * height - inside);
      for (const [id, b] of dotBoxes) if (id !== t.id) cost += 4 * overlap(box, b);
      for (const b of labelBoxes) cost += 4 * overlap(box, b);
      for (const b of zoneBoxes) cost += overlap(box, b);
      if (box.x < midX && box.x + width > midX) cost += 400;
      if (box.y < midY && box.y + height > midY) cost += 400;
      return { ...s, box, cost };
    });
    const side = sides.reduce((best, s) => (s.cost < best.cost ? s : best));
    labelBoxes.push(side.box);
    let y = side.y;
    for (const p of parts) {
      const x = side.align === "left" ? side.x : side.align === "right" ? side.x + width - p.width : side.x + (width - p.width) / 2;
      group.push({ ...text(p.id, x, y, p.wrapped, { fontSize: p.size, font, color: p.color, originalText: p.words, customData: tag(p.data) }), textAlign: side.align });
      y += p.height + 4;
    }
    elements.push(...group.map((e) => ({ ...e, groupIds })));
  });

  // The ordered list. It is worked out from the board, so it's locked; only the stop line can be dragged.
  const listX = right + L.listGap;
  const list = { font, locked: true };
  elements.push(text(elementIds.listTitle, listX, L.y, "In order", { ...list, fontSize: 24, customData: tag({ kind: "list" }) }));
  let y = L.y + 52;
  const stopLine = () => {
    const groupIds = [elementIds.stopGroup];
    elements.push(
      { ...line(elementIds.stop, listX, y - 4, L.listWidth, { color: STOP_RED, dashed: true, customData: tag({ kind: "stop", after: above }) }), strokeWidth: 2, groupIds },
      { ...text(elementIds.stopLabel, listX, y + 4, board.stop?.label ?? DEFAULT_STOP_LABEL, { fontSize: SMALL_FONT_SIZE, font, color: STOP_RED, customData: tag({ kind: "stop-label" }) }), groupIds },
    );
    y += 56;
  };
  ordered.forEach((t, i) => {
    if (board.stop && i === above) stopLine();
    const { fill, ink, words: color } = lookOf(t, i < above);
    const wrapped = wrapText(t.text, L.listWidth - L.listNumberWidth, FONT_SIZE, font);
    if (grouped) {
      // The number sits in a small copy of its dot.
      const r = LIST_DOT_RADIUS;
      const middle = y + textHeight("1", FONT_SIZE) / 2;
      const number = { ...list, fontSize: SMALL_FONT_SIZE, width: 2 * r, align: "center" as const, color: ink, customData: tag({ kind: "list-number" }) };
      elements.push(
        { ...rectangle(elementIds.listDot(t.id), listX - 5, middle - r, 2 * r, 2 * r, { fill, stroke: "transparent", locked: true, customData: tag({ kind: "list" }) }), type: "ellipse" },
        text(elementIds.listNumber(t.id), listX - 5, middle - textHeight("1", SMALL_FONT_SIZE) / 2, `${i + 1}`, number),
      );
    } else elements.push(text(elementIds.listNumber(t.id), listX, y, `${i + 1}`, { ...list, color, customData: tag({ kind: "list-number" }) }));
    elements.push(
      text(elementIds.listText(t.id), listX + L.listNumberWidth, y, wrapped, { ...list, color, originalText: t.text, customData: tag({ kind: "list" }) }),
    );
    y += textHeight(wrapped, FONT_SIZE) + L.rowGap;
  });
  if (board.stop && above >= ordered.length) stopLine();

  // Loose notes sit far enough below the board not to read as any task's note.
  let noteY = bottom + L.noteDistance + 60;
  for (const n of board.notes ?? []) {
    if (n.near) continue;
    const wrapped = wrapText(n.text, 600, SMALL_FONT_SIZE, font);
    elements.push(text(elementIds.note(noteCount++), L.x, noteY, wrapped, { fontSize: SMALL_FONT_SIZE, font, color: GREY, originalText: n.text, customData: tag({ kind: "note" }) }));
    noteY += textHeight(wrapped, SMALL_FONT_SIZE) + 12;
  }

  return scene(elements, font);
}

/** What `e39g draft` prints about the board: what comes first. */
export function describeBoard(board: ImpactUrgencyBoard): string[] {
  const ordered = inOrder(board.tasks);
  if (!ordered.length) return [];
  const names = (tasks: ImpactUrgencyTask[]) => tasks.map((t) => t.text).join(", ") || "nothing";
  return board.stop ? [`Above "${board.stop.label ?? DEFAULT_STOP_LABEL}": ${names(ordered.slice(0, board.stop.after))}`] : [`First in order: ${names(ordered.slice(0, 3))}`];
}
