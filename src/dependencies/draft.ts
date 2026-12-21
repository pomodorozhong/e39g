import {
  DEFAULT_FONT,
  elbowArrow,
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
import { Graph, type Readiness } from "./graph.js";
import type { DependenciesBoard, DependenciesTask } from "./schema.js";

export const LAYOUT = {
  cardWidth: 220,
  cardPadding: 14,
  minCardHeight: 64,
  /** Room for the tag above a card. */
  tagHeight: 22,
  tagSize: 12,
  /** Gap between columns, where arrows turn. */
  columnGap: 110,
  /** Space left of the first column for the band labels. */
  laneLabelWidth: 170,
  lanePadding: 26,
  minLaneHeight: 130,
  stackGap: 22,
  /** Size of the dot on the corner of a task in progress. */
  doingDot: 18,
  /** How far a horizontal arrow run keeps from the cards it passes. */
  arrowClearance: 7,
  /** How close (in canvas units) a free text must be to a card to count as its note. */
  noteDistance: 120,
} as const;

/** Fills by readiness, from Excalidraw's own palette so its colour picker shows them. */
export const FILLS: Record<Readiness, string> = { done: "#e9ecef", go: "#b2f2bb", blocked: "#ffc9c9" };
/** A task in progress has a dot this colour on its top-right corner. */
export const DOING_DOT = "#2f9e44";
const PAPER = "#fdfcf8";
const INK = "#1e1e1e";
const GREY = "#868e96";
const TAG_INK = "#495057";
const DONE_TAG_INK = "#adb5bd";
const GO_INK = "#2f9e44";
const LANE_LINE = "#343a40";
const DONE_OPACITY = 60;

/** The band for tasks with no value in the lanes field. Board ids can't contain ":", so this never collides. */
export const NO_LANE = ":none";

/** The ids e39g gives the elements it draws, so they can be found again. */
export const elementIds = {
  title: "e39g:title",
  legend: (part: string) => `e39g:legend:${part}`,
  column: (n: number) => `e39g:step:${n}`,
  lane: (id: string) => `e39g:lane:${id}`,
  laneLabel: (id: string) => `e39g:lane-label:${id}`,
  laneDivider: (id: string) => `e39g:lane-divider:${id}`,
  task: (id: string) => `e39g:task:${id}`,
  taskText: (id: string) => `e39g:task-text:${id}`,
  taskTag: (id: string) => `e39g:task-tag:${id}`,
  taskDot: (id: string) => `e39g:task-dot:${id}`,
  /** Groups a card with its tag and its dot, so they move together. */
  taskGroup: (id: string) => `e39g:card:${id}`,
  blocks: (from: string, to: string) => `e39g:blocks:${from}:${to}`,
  note: (i: number) => `e39g:note:${i}`,
};

/** Data e39g keeps on each element it draws, under customData.e39g. */
export type DependenciesE39gData =
  | { kind: "title"; template: "dependencies"; lanes?: string; font?: FontName }
  | { kind: "legend" }
  | { kind: "column"; wait: number }
  | { kind: "lane"; field: string; id: string | null }
  | { kind: "lane-label"; lane: string | null }
  | { kind: "lane-divider" }
  | { kind: "task"; id: string; groups?: Record<string, string>; data?: Record<string, unknown>; drawn?: DrawnTask }
  | { kind: "task-tag"; task: string }
  | { kind: "task-dot"; task: string }
  | { kind: "blocks" }
  | { kind: "note"; near?: string };

/**
 * How the draft drew a task: its column, its colour, and the arrows out of it. `e39g read` compares
 * the drawing with this rather than with the board file, which an earlier read may have rewritten
 * without the drawing being drawn again.
 */
export interface DrawnTask {
  column: number;
  readiness: Readiness;
  /** The tasks this one has an arrow to. */
  blocks?: string[];
}

const tag = (data: DependenciesE39gData) => ({ e39g: data });

/** The column a task sits in: 0 for done, 1 for can start now, 2 for waits on one task, and so on. */
export const columnOf = (graph: Graph, id: string) => graph.wait(id) + 1;

export function columnName(n: number): string {
  if (n === 0) return "Done";
  if (n === 1) return "Can start now";
  if (n === 2) return "Waits on 1 task";
  return `Waits on ${n - 1} in a row`;
}

/** The bands to draw for a lanes field, in board order, with "No <field>" last when some task has no value. */
export function lanesOf(board: DependenciesBoard, field: string | undefined): { id: string; label: string }[] {
  if (field === undefined) return [{ id: NO_LANE, label: "" }];
  const values = board.groups?.[field] ?? [];
  const lanes = values.map((v) => ({ id: v.id, label: v.label }));
  if (board.tasks.some((t) => t.groups?.[field] === undefined)) lanes.push({ id: NO_LANE, label: `No ${fieldName(field)}` });
  return lanes;
}

/** How to say a group field's name in a sentence: "PR" for pr, otherwise as written. */
export function fieldName(field: string): string {
  return field.length <= 3 ? field.toUpperCase() : field;
}

interface Placed {
  task: DependenciesTask;
  wrapped: string;
  height: number;
  notes: { text: string; wrapped: string; height: number }[];
}

/** A filled dot centred on (cx, cy), with a paper-coloured ring so it stands off the card's corner. */
function dot(id: string, cx: number, cy: number, size: number, options: { locked?: boolean; customData?: Record<string, unknown> }): ExElement {
  const el = rectangle(id, cx - size / 2, cy - size / 2, size, size, { fill: DOING_DOT, stroke: PAPER, ...options });
  el.type = "ellipse";
  el.strokeWidth = 2;
  return el;
}

/**
 * Turn a dependencies board file into an Excalidraw drawing, laid out by how
 * soon each task can start. `lanes` overrides the board's own lanes field.
 */
export function draftDependencies(board: DependenciesBoard, options: { lanes?: string } = {}): ExScene {
  const L = LAYOUT;
  const W = L.cardWidth;
  const font = board.font ?? DEFAULT_FONT;
  const wrap = (t: string, width: number, size: number) => wrapText(t, width, size, font);
  const field = options.lanes ?? board.lanes;
  if (field !== undefined && !Object.hasOwn(board.groups ?? {}, field)) throw new Error(`No group field is called "${field}".`);

  const graph = new Graph(board.tasks);
  const byId = new Map(board.tasks.map((t) => [t.id, t]));
  const lanes = lanesOf(board, field);
  const laneOf = (t: DependenciesTask) => (field === undefined ? NO_LANE : (t.groups?.[field] ?? NO_LANE));
  const notesNear = new Map<string, string[]>();
  const looseNotes: string[] = [];
  for (const note of board.notes ?? []) {
    if (note.near) notesNear.set(note.near, [...(notesNear.get(note.near) ?? []), note.text]);
    else looseNotes.push(note.text);
  }

  // Place tasks column by column. Within a cell, tasks sit in the order of their blockers, so arrows cross less.
  const columns = Math.max(1, ...board.tasks.map((t) => columnOf(graph, t.id) + 1));
  const rank = new Map<string, number>();
  const cells = new Map<string, Placed[]>();
  const cellKey = (c: number, lane: string) => `${c}\u0000${lane}`;
  const fileIndex = new Map(board.tasks.map((t, i) => [t.id, i]));
  for (let c = 0; c < columns; c++) {
    const here = graph.order.filter((id) => columnOf(graph, id) === c);
    const weight = (id: string) => {
      const ranks = graph.parents.get(id)!.filter((p) => rank.has(p)).map((p) => rank.get(p)!);
      return ranks.length ? ranks.reduce((a, b) => a + b, 0) / ranks.length : -1;
    };
    here.sort((a, b) => weight(a) - weight(b) || fileIndex.get(a)! - fileIndex.get(b)!);
    for (const id of here) {
      rank.set(id, rank.size);
      const task = byId.get(id)!;
      const wrapped = wrap(task.text, W - 2 * L.cardPadding, FONT_SIZE);
      const height = Math.max(L.minCardHeight, textHeight(wrapped, FONT_SIZE) + 2 * L.cardPadding);
      const notes = (notesNear.get(id) ?? []).map((t) => {
        const w = wrap(t, W, SMALL_FONT_SIZE);
        return { text: t, wrapped: w, height: textHeight(w, SMALL_FONT_SIZE) };
      });
      const key = cellKey(c, laneOf(task));
      cells.set(key, [...(cells.get(key) ?? []), { task, wrapped, height, notes }]);
    }
  }

  const tagRoom = (p: Placed) => (p.task.tag ? L.tagHeight : 0);
  const notesRoom = (p: Placed) => p.notes.reduce((s, n) => s + n.height + 6, 0);
  const placedHeight = (p: Placed) => tagRoom(p) + p.height + 6 + notesRoom(p);
  const laneHeights = lanes.map((lane) =>
    Math.max(
      L.minLaneHeight,
      ...Array.from({ length: columns }, (_, c) => (cells.get(cellKey(c, lane.id)) ?? []).reduce((s, p) => s + placedHeight(p) + L.stackGap, 0) + 2 * L.lanePadding),
    ),
  );
  const laneTops = laneHeights.map((_, i) => laneHeights.slice(0, i).reduce((a, b) => a + b, 0));
  const boardHeight = laneHeights.reduce((a, b) => a + b, 0);
  const colX = (c: number) => c * (W + L.columnGap);
  const left = -L.laneLabelWidth;
  const right = colX(columns - 1) + W + 30;

  const elements: ExElement[] = [];
  const titleData: DependenciesE39gData = { kind: "title", template: "dependencies", ...(field !== undefined ? { lanes: field } : {}), ...(board.font ? { font: board.font } : {}) };
  elements.push(text(elementIds.title, left, -170, board.title, { fontSize: 36, font, customData: tag(titleData) }));

  // The legend: a swatch for each status, then what the small caps above a card are.
  {
    const y = -112;
    const SW = 34;
    const SH = 22;
    let x = left;
    const items: { key: string; fill: string; label: string; dot?: boolean; faded?: boolean }[] = [
      { key: "go", fill: FILLS.go, label: "Can start now" },
      { key: "doing", fill: FILLS.go, label: "In progress", dot: true },
      { key: "blocked", fill: FILLS.blocked, label: "Blocked" },
      { key: "done", fill: FILLS.done, label: "Done", faded: true },
    ];
    for (const item of items) {
      const swatch = rectangle(elementIds.legend(item.key), x, y, SW, SH, { fill: item.fill, stroke: "transparent", locked: true, customData: tag({ kind: "legend" }) });
      if (item.faded) swatch.opacity = DONE_OPACITY;
      elements.push(swatch);
      if (item.dot) elements.push(dot(elementIds.legend(`${item.key}-dot`), x + SW, y, 10, { locked: true, customData: tag({ kind: "legend" }) }));
      const label = text(elementIds.legend(`${item.key}-label`), x + SW + 10, y + 1, item.label, { fontSize: SMALL_FONT_SIZE, font, color: GREY, locked: true, customData: tag({ kind: "legend" }) });
      elements.push(label);
      x += SW + 10 + label.width + 36;
    }
    elements.push(
      text(elementIds.legend("tag"), x, y + 1, "Small caps above a card: a note on that task", { fontSize: SMALL_FONT_SIZE, font, color: GREY, locked: true, customData: tag({ kind: "legend" }) }),
    );
  }

  for (let c = 0; c < columns; c++)
    elements.push(
      text(elementIds.column(c), colX(c), -40, columnName(c), { fontSize: SMALL_FONT_SIZE, font, color: c === 1 ? GO_INK : GREY, locked: true, customData: tag({ kind: "column", wait: c - 1 }) }),
    );

  // Bands are locked, see-through rectangles behind the cards, so dragging cards never moves them.
  lanes.forEach((lane, i) => {
    const laneId = lane.id === NO_LANE ? null : lane.id;
    if (field !== undefined)
      elements.push(
        rectangle(elementIds.lane(lane.id), left, laneTops[i], right - left, laneHeights[i], { stroke: "transparent", locked: true, customData: tag({ kind: "lane", field, id: laneId }) }),
      );
    if (i > 0)
      elements.push(line(elementIds.laneDivider(lane.id), left, laneTops[i], right - left, { color: LANE_LINE, dashed: true, locked: true, customData: tag({ kind: "lane-divider" }) }));
    if (lane.label) {
      const wrapped = wrap(lane.label, 140, FONT_SIZE);
      elements.push(
        text(elementIds.laneLabel(lane.id), left + 12, laneTops[i] + L.lanePadding, wrapped, {
          originalText: lane.label,
          font,
          color: laneId === null ? GREY : INK,
          locked: true,
          customData: tag({ kind: "lane-label", lane: laneId }),
        }),
      );
    }
  });

  // Cards: the tag above (left unlocked, so its words can be edited), then the card and its words, the dot on a task in progress, then its notes.
  const boxes = new Map<string, ExElement>();
  const drawn = graph.drawnEdges();
  const arrowsOut = new Map<string, string[]>();
  for (const e of drawn) arrowsOut.set(e.from, [...(arrowsOut.get(e.from) ?? []), e.to]);
  const extents = new Map<string, { top: number; bottom: number }>();
  let noteCount = 0;
  lanes.forEach((lane, li) => {
    for (let c = 0; c < columns; c++) {
      let y = laneTops[li] + L.lanePadding;
      for (const p of cells.get(cellKey(c, lane.id)) ?? []) {
        const { task } = p;
        const st = graph.readiness(task.id);
        const x = colX(c);
        const top = y;
        // A card with a tag or a dot is one group with them, so dragging the card takes them along.
        const doing = graph.isDoing(task.id);
        const groupIds = task.tag || doing ? [elementIds.taskGroup(task.id)] : undefined;
        if (task.tag) {
          const tagText = text(elementIds.taskTag(task.id), x, y, task.tag.toUpperCase(), {
            fontSize: L.tagSize,
            font,
            width: Math.max(W, estimateTextWidth(task.tag.toUpperCase(), L.tagSize, font)),
            color: st === "done" ? DONE_TAG_INK : TAG_INK,
            originalText: task.tag.toUpperCase(),
            customData: tag({ kind: "task-tag", task: task.id }),
          });
          tagText.groupIds = groupIds;
          elements.push(tagText);
          y += L.tagHeight;
        }
        const groups = task.groups && Object.keys(task.groups).length ? { ...task.groups } : undefined;
        const box = rectangle(elementIds.task(task.id), x, y, W, p.height, {
          fill: FILLS[st],
          stroke: "transparent",
          customData: tag({
            kind: "task",
            id: task.id,
            ...(groups ? { groups } : {}),
            ...(task.data ? { data: task.data } : {}),
            drawn: { column: c, readiness: st, ...(arrowsOut.has(task.id) ? { blocks: arrowsOut.get(task.id) } : {}) },
          }),
        });
        box.boundElements = [{ type: "text", id: elementIds.taskText(task.id) }];
        if (groupIds) box.groupIds = groupIds;
        const label = text(elementIds.taskText(task.id), x + L.cardPadding, 0, p.wrapped, {
          containerId: box.id,
          width: W - 2 * L.cardPadding,
          originalText: task.text,
          font,
          color: st === "done" ? GREY : INK,
        });
        label.y = y + (p.height - label.height) / 2;
        if (groupIds) label.groupIds = groupIds;
        if (st === "done") box.opacity = label.opacity = DONE_OPACITY;
        elements.push(box, label);
        if (doing) {
          // After the card and its words, so it sits on top of the corner; it never reaches the words.
          const d = dot(elementIds.taskDot(task.id), x + W, y, L.doingDot, { customData: tag({ kind: "task-dot", task: task.id }) });
          d.groupIds = [elementIds.taskGroup(task.id)];
          elements.push(d);
        }
        boxes.set(task.id, box);
        y += p.height + 6;
        for (const note of p.notes) {
          elements.push(
            text(elementIds.note(noteCount++), x, y, note.wrapped, { fontSize: SMALL_FONT_SIZE, font, color: GREY, originalText: note.text, customData: tag({ kind: "note", near: task.id }) }),
          );
          y += note.height + 6;
        }
        extents.set(task.id, { top, bottom: y });
        y += L.stackGap;
      }
    }
  });

  // Loose notes sit far enough below the board not to read as any card's note.
  let noteY = boardHeight + L.noteDistance + 40;
  for (const note of looseNotes) {
    const wrapped = wrap(note, 2 * W, SMALL_FONT_SIZE);
    elements.push(text(elementIds.note(noteCount++), 0, noteY, wrapped, { fontSize: SMALL_FONT_SIZE, font, color: GREY, originalText: note, customData: tag({ kind: "note" }) }));
    noteY += textHeight(wrapped, SMALL_FONT_SIZE) + 12;
  }

  // Arrows: out of a card's right side, into the next card's left side, ends spread out,
  // and no horizontal run through another card, its tag or its notes.
  const spread = new Map<string, number>();
  for (const [key, other] of [
    ["from", "to"],
    ["to", "from"],
  ] as const) {
    const byEnd = new Map<string, typeof drawn>();
    for (const e of drawn) byEnd.set(e[key], [...(byEnd.get(e[key]) ?? []), e]);
    for (const [, es] of byEnd) {
      es.sort((a, b) => boxes.get(a[other])!.y - boxes.get(b[other])!.y || rank.get(a[other])! - rank.get(b[other])!);
      es.forEach((e, i) => spread.set(`${key}:${e.from}:${e.to}`, (i + 1) / (es.length + 1)));
    }
  }
  const share = (e: { from: string; to: string }, key: "from" | "to") => spread.get(`${key}:${e.from}:${e.to}`)!;
  const gap = 4;
  // First pick each arrow's route with a turn in the middle of a gap: straight across then down into its
  // target (late), down first then across (early), or under the cards in between (channel). The gaps between
  // columns hold no cards, so where exactly an arrow turns in a gap doesn't change which route is clear.
  // A route is also not clear where its run would lie along an earlier arrow's run: runs that meet head on in
  // a gap where both turn are fine, since the turns get ordered below, but no order helps runs that overlap
  // further than that, as when both cross the same column at one height.
  type Turn = { gap: number; yIn: number; yOut: number; x?: number };
  const touch = 4;
  const runs: { y: number; x0: number; x1: number }[] = [];
  const free = (...rs: [number, number, number][]) =>
    rs.every(([y, x0, x1]) => !runs.some((r) => Math.abs(r.y - y) <= touch && Math.min(x1, r.x1) - Math.max(x0, r.x0) > 0));
  const claim = (...rs: [number, number, number][]) => {
    for (const [y, x0, x1] of rs) runs.push({ y, x0, x1 });
  };
  const routes = drawn.map((e) => {
    const a = boxes.get(e.from)!;
    const b = boxes.get(e.to)!;
    const sx = a.x + W + gap;
    const sy = a.y + a.height * share(e, "from");
    const tx = b.x - gap;
    const ty = b.y + b.height * share(e, "to");
    const others = [...boxes.entries()].filter(([id]) => id !== e.from && id !== e.to).map(([id, box]) => ({ box, ...extents.get(id)! }));
    const clear = (y: number, x0: number, x1: number) =>
      !others.some(({ box, top, bottom }) => box.x - L.arrowClearance < Math.max(x0, x1) && box.x + W + L.arrowClearance > Math.min(x0, x1) && y > top - 8 && y < bottom + 8);
    const mid = L.columnGap / 2;
    const afterA = Math.round(a.x + W);
    const beforeB = Math.round(b.x - L.columnGap);
    const late = b.x - mid;
    const lateRuns: [number, number, number][] = [[sy, sx, late], [ty, late, tx]];
    if (clear(sy, sx, late) && free(...lateRuns)) {
      claim(...lateRuns);
      return { e, a, b, sx, sy, tx, ty, turns: [{ gap: beforeB, yIn: sy, yOut: ty }] as Turn[] };
    }
    const early = a.x + W + mid;
    const earlyRuns: [number, number, number][] = [[sy, sx, early], [ty, early, tx]];
    if (clear(ty, early, tx) && free(...earlyRuns)) {
      claim(...earlyRuns);
      return { e, a, b, sx, sy, tx, ty, turns: [{ gap: afterA, yIn: sy, yOut: ty }] as Turn[] };
    }
    // The channel runs under the cards in between, and further down while it would lie along another run.
    const between = others.filter(({ box }) => box.x > a.x + W && box.x < b.x);
    let channel = Math.max(sy, ty, ...between.map(({ bottom }) => bottom + 20));
    while (!free([channel, early, late])) channel += 12;
    claim([sy, sx, early], [channel, early, late], [ty, late, tx]);
    return { e, a, b, sx, sy, tx, ty, channel, turns: [{ gap: afterA, yIn: sy, yOut: channel }, { gap: beforeB, yIn: channel, yOut: ty }] as Turn[] };
  });

  // Then share out the places to turn in each gap. A turn's run in comes from the left at yIn and its run out
  // leaves to the right at yOut, so the order of two turns decides whether a run lies along the other arrow's
  // run (the worst: two arrows look like one) or crosses its upright. Pick the order with the least of both.
  const costLeftOf = (p: Turn, q: Turn) => {
    const within = (y: number, t: Turn) => y > Math.min(t.yIn, t.yOut) + touch && y < Math.max(t.yIn, t.yOut) - touch;
    let cost = 0;
    // p left of q: p's run out passes q's upright, and q's run in passes p's upright.
    if (Math.abs(p.yOut - q.yIn) <= touch || Math.abs(p.yOut - q.yOut) <= touch) cost += 100;
    if (within(p.yOut, q)) cost += 1;
    if (within(q.yIn, p)) cost += 1;
    return cost;
  };
  const byGap = new Map<number, Turn[]>();
  for (const r of routes) for (const t of r.turns) byGap.set(t.gap, [...(byGap.get(t.gap) ?? []), t]);
  // Turns sit up to 20 apart around the gap's middle, and closer when more share a gap, but never on one
  // place: two uprights there would look like one arrow. They stay 28 clear of the cards on each side.
  const room = L.columnGap - 2 * gap - 2 * 28;
  for (const [gapLeft, ts] of byGap) {
    const order = orderTurns(ts, costLeftOf);
    const step = order.length > 1 ? Math.min(20, room / (order.length - 1)) : 0;
    order.forEach((t, i) => (t.x = gapLeft + L.columnGap / 2 + (i - (order.length - 1) / 2) * step));
  }

  for (const r of routes) {
    const { e, a, b, sx, sy, tx, ty } = r;
    const [first, second] = r.turns;
    const points: [number, number][] =
      second === undefined
        ? [[sx, sy], [first!.x!, sy], [first!.x!, ty], [tx, ty]]
        : [[sx, sy], [first!.x!, sy], [first!.x!, r.channel!], [second.x!, r.channel!], [second.x!, ty], [tx, ty]];
    const id = elementIds.blocks(e.from, e.to);
    elements.push(
      elbowArrow(id, points, { elementId: a.id, fixedPoint: [1 + gap / W, share(e, "from")], gap }, { elementId: b.id, fixedPoint: [-gap / W, share(e, "to")], gap }, { customData: tag({ kind: "blocks" }) }),
    );
    a.boundElements!.push({ type: "arrow", id });
    b.boundElements!.push({ type: "arrow", id });
  }

  return scene(elements, font, {
    viewBackgroundColor: PAPER,
    currentItemBackgroundColor: FILLS.go,
    currentItemFillStyle: "solid",
    currentItemRoundness: "sharp",
  });
}

/**
 * Orders the turns in one gap from left to right, cheapest first by `costLeftOf(p, q)`. Up to 12 turns, the
 * cheapest order of all, found by the cheapest way to fill each set of leftmost places; for more, the turn
 * that costs least to put next, one at a time.
 */
export function orderTurns<T>(turns: T[], costLeftOf: (p: T, q: T) => number): T[] {
  const n = turns.length;
  const cost = turns.map((p) => turns.map((q) => (p === q ? 0 : costLeftOf(p, q))));
  // Putting p next, left of every turn not yet placed.
  const next = (p: number, placed: (q: number) => boolean) => cost[p]!.reduce((s, c, q) => (placed(q) ? s : s + c), 0);
  if (n <= 12) {
    // best[m]: the least cost of putting the turns in set m (a bit each) in the leftmost places, and which came last.
    const best = Array.from({ length: 1 << n }, () => ({ cost: Infinity, last: -1 }));
    best[0]!.cost = 0;
    for (let m = 0; m < 1 << n; m++)
      for (let p = 0; p < n; p++) {
        if (m & (1 << p)) continue;
        const c = best[m]!.cost + next(p, (q) => q === p || (m & (1 << q)) !== 0);
        if (c < best[m | (1 << p)]!.cost) best[m | (1 << p)] = { cost: c, last: p };
      }
    const order: T[] = [];
    for (let m = (1 << n) - 1; m; m &= ~(1 << best[m]!.last)) order.unshift(turns[best[m]!.last]!);
    return order;
  }
  const rest = turns.map((_, i) => i);
  const order: T[] = [];
  while (rest.length) {
    const left = (p: number) => next(p, (q) => q === p || !rest.includes(q));
    let pick = 0;
    for (let i = 1; i < rest.length; i++) if (left(rest[i]!) < left(rest[pick]!)) pick = i;
    order.push(turns[rest.splice(pick, 1)[0]!]!);
  }
  return order;
}

/** The group field never checked for splits. */
export const SPLIT_EXEMPT = "owner";

/** What `e39g draft` prints about a board: what can start, split groups, and arrows left off as implied. */
export function describeBoard(board: DependenciesBoard): string[] {
  const graph = new Graph(board.tasks);
  const text = new Map(board.tasks.map((t) => [t.id, t.text]));
  const names = (ids: string[]) => ids.map((id) => text.get(id)).join("; ");
  const lines = [`Can start now: ${names(graph.canStart()) || "nothing"}`];
  // Work passing between owners is the point of a plan, so owners are never split; groups such as PRs are meant to finish as one batch.
  for (const [field, values] of Object.entries(board.groups ?? {}).filter(([f]) => f !== SPLIT_EXEMPT))
    for (const s of graph.splits(field, values.map((v) => v.id))) {
      const label = values.find((v) => v.id === s.group)!.label;
      lines.push(`Split: ${label} waits on ${names(s.outside)} in the middle.`);
    }
  for (const e of graph.edges) if (e.implied) lines.push(`Implied, so not drawn: "${text.get(e.from)}" blocks "${text.get(e.to)}" already follows from other arrows.`);
  for (const e of graph.doneBeforeBlocker())
    lines.push(`Done before its blocker, so the arrow isn't drawn: "${text.get(e.to)}" is done, but "${text.get(e.from)}", which blocks it, isn't.`);
  return lines;
}
