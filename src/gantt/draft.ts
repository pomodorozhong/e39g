import { Graph, type Readiness } from "../dependencies/graph.js";
import {
  DEFAULT_FONT,
  elbowArrow,
  estimateTextWidth,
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
import { buildAxis, xAt, type Axis, type Knot } from "./axis.js";
import { LEAD, Router, type Box, type Exit } from "./route.js";
import { finishOf, schedule, workingHours, type Placed } from "./schedule.js";
import { BoardFileError, DEFAULT_VIEW, OWNER, ownerOf, type GanttBoard, type GanttTask, type GanttView } from "./schema.js";
import { clock, DAY, dayLabel, dayOf, formatEstimate, formatTime, HOUR, isWeekend, parseEstimate, parseTime, when } from "./time.js";

export const LAYOUT = {
  barHeight: 24,
  /** The least a bar is drawn wide, however short its task. */
  minBarWidth: 8,
  diamond: 22,
  dot: 14,
  /** Bars view: the task list left of the chart, by where each of its columns starts. */
  list: { left: -700, textWidth: 330, who: -355, whoWidth: 140, takes: -205, ends: -130 },
  minRowHeight: 46,
  /** Lanes view. */
  laneLabelWidth: 200,
  lanePadding: 24,
  subRowGap: 30,
  /** How far apart two tasks in one sub-row stay, so an arrow fits between them. */
  itemGap: 40,
  wordsWidth: 220,
  flagWidth: 240,
  /** How close (in canvas units) a free text must be to a task to count as its note. */
  noteDistance: 120,
} as const;

/** Fills by readiness: the dependencies template's, so the two read alike. */
export const FILLS: Record<Readiness, string> = { done: "#e9ecef", go: "#b2f2bb", blocked: "#ffc9c9" };
export const DOING_DOT = "#2f9e44";
export const PIN = "#1971c2";
const GOAL = "#1e1e1e";
const PAPER = "#fdfcf8";
const INK = "#1e1e1e";
const GREY = "#868e96";
const FAINT = "#e9ecef";
const SHADE = "#f1f3f5";
const DAY_LINE = "#adb5bd";
const LANE_LINE = "#343a40";
const NOW = "#e03131";
const DONE_OPACITY = 60;

/** The lane for tasks nobody owns. Board ids can't contain ":", so this never collides. */
export const NO_OWNER = ":none";

/** The ids e39g gives the elements it draws, so they can be found again. */
export const elementIds = {
  title: "e39g:title",
  timeline: "e39g:timeline",
  legend: (part: string) => `e39g:legend:${part}`,
  grid: (part: string) => `e39g:grid:${part}`,
  lane: (id: string) => `e39g:lane:${id}`,
  laneLabel: (id: string) => `e39g:lane-label:${id}`,
  task: (id: string) => `e39g:task:${id}`,
  /** The second and later sittings of a task; its first is the task's own element. */
  sitting: (id: string, n: number) => `e39g:sitting:${id}:${n}`,
  taskText: (id: string) => `e39g:task-text:${id}`,
  taskDot: (id: string) => `e39g:task-dot:${id}`,
  taskPin: (id: string) => `e39g:task-pin:${id}`,
  taskPole: (id: string) => `e39g:task-pole:${id}`,
  /** Groups everything that shows a task on the chart, so it moves together. */
  taskGroup: (id: string) => `e39g:task-group:${id}`,
  blocks: (from: string, to: string) => `e39g:blocks:${from}:${to}`,
  note: (i: number) => `e39g:note:${i}`,
};

/** Data e39g keeps on each element it draws, under customData.e39g. */
export type GanttE39gData =
  | ({ kind: "title"; template: "gantt"; view: GanttView } & Pick<GanttBoard, "now" | "font" | "groups" | "calendar">)
  | { kind: "timeline"; knots: Knot[] }
  | { kind: "legend" }
  | { kind: "grid" }
  | { kind: "lane"; id: string | null }
  | { kind: "lane-label"; lane: string | null }
  | { kind: "task"; id: string; task: KeptFields; drawn: DrawnTask }
  | { kind: "sitting"; task: string; x: number; width: number }
  | { kind: "task-text"; task: string }
  | { kind: "task-dot"; task: string }
  | { kind: "task-pin"; task: string }
  | { kind: "task-pole"; task: string }
  | { kind: "blocks" }
  | { kind: "note"; near?: string };

/** The fields of a task that its place and colour don't show. */
export type KeptFields = Pick<GanttTask, "groups" | "kind" | "finished" | "split" | "filler" | "data">;

/**
 * How the draft drew a task. `e39g read` compares the drawing with this rather than with the board
 * file, which an earlier read may have rewritten without the drawing being drawn again.
 */
export interface DrawnTask {
  x: number;
  y: number;
  width: number;
  /** How far right of its left edge the task's start is: half its width for a diamond, else 0. */
  origin: number;
  fill: string;
  estimate: string;
  notBefore?: string;
  readiness: Readiness;
  /** The tasks this one has an arrow to. */
  blocks?: string[];
  /** The tasks it blocks without an arrow, because others imply it or one of the two is done. */
  leftOff?: string[];
}

const tag = (data: GanttE39gData) => ({ e39g: data });

/** A straight line down from (x, y). */
function upright(id: string, x: number, y: number, height: number, options: { color: string; dashed?: boolean; width?: number; locked?: boolean; customData: Record<string, unknown> }): ExElement {
  const { width = 1, ...rest } = options;
  return { ...line(id, x, y, 0, rest), strokeWidth: width, height, points: [[0, 0], [0, height]] };
}

/** A filled dot centred on (cx, cy), with a paper-coloured ring so it stands off the bar's corner. */
function dot(id: string, cx: number, cy: number, fill: string, customData: Record<string, unknown>, locked = false): ExElement {
  const size = LAYOUT.dot;
  return { ...rectangle(id, cx - size / 2, cy - size / 2, size, size, { fill, stroke: PAPER, customData, locked }), type: "ellipse" };
}

/** The lanes to draw: every owner in board order, then "No owner" when some task has none. */
export function lanesOf(board: GanttBoard): { id: string; label: string }[] {
  const owners = board.groups && Object.hasOwn(board.groups, OWNER) ? board.groups[OWNER] : [];
  const lanes = owners.map((o) => ({ id: o.id, label: o.label }));
  if (!lanes.length || board.tasks.some((t) => ownerOf(t) === undefined)) lanes.push({ id: NO_OWNER, label: "No owner" });
  return lanes;
}

/** What drawing the tasks one way or the other gives the shared parts: the chart's edges, and where arrows may go. */
interface Chart {
  left: number;
  bottom: number;
  /** What arrows keep clear of. */
  boxes: Box[];
}

/** The longest plan worth drawing by the hour. A mistyped year would otherwise give a drawing too big to open. */
const LONGEST = 366 * DAY;

function refuseTooLong(board: GanttBoard, placed: Map<string, Placed>, now: number) {
  const late = board.tasks.find((t) => placed.get(t.id)!.end - now > LONGEST);
  if (!late) return;
  const { end } = placed.get(late.id)!;
  throw new BoardFileError(`"${late.text}" would end ${dayLabel(dayOf(end))} ${formatTime(end).slice(0, 4)}, more than a year after the board's now, which is too long to draw by the hour. Check its notBefore and estimate, and those of the tasks before it.`);
}

class Drawing {
  readonly L = LAYOUT;
  readonly font: FontName;
  readonly now: number;
  readonly placed: Map<string, Placed>;
  readonly axis: Axis;
  readonly graph: Graph;
  /** The chart's right edge: the end of the time line, or of the words that run past it. */
  right: number;
  readonly notes = new Map<string, string[]>();
  readonly elements: ExElement[] = [];
  /** Each task's first and last element on the chart: arrows go into the first and out of the last. */
  readonly shapes = new Map<string, { first: ExElement; last: ExElement }>();
  private readonly arrowsOut = new Map<string, string[]>();
  private noteCount = 0;

  constructor(
    readonly board: GanttBoard,
    readonly view: GanttView,
  ) {
    this.font = board.font ?? DEFAULT_FONT;
    this.now = parseTime(board.now)!;
    this.placed = schedule(board);
    refuseTooLong(board, this.placed, this.now);
    this.axis = buildAxis(board, this.placed);
    this.graph = new Graph(board.tasks);
    this.right = this.axis.knots.at(-1)![1];
    for (const e of this.graph.drawnEdges()) this.arrowsOut.set(e.from, [...(this.arrowsOut.get(e.from) ?? []), e.to]);
    for (const n of board.notes ?? []) if (n.near) this.notes.set(n.near, [...(this.notes.get(n.near) ?? []), n.text]);
  }

  x = (minute: number) => Math.round(Math.max(0, xAt(this.axis.knots, minute)) * 10) / 10;
  wrap = (words: string, width: number, size: number = SMALL_FONT_SIZE) => wrapText(words, width, size, this.font);
  widthOf = (words: string) => estimateTextWidth(words, SMALL_FONT_SIZE, this.font);

  /** Locked small text that isn't part of any task. */
  label(id: string, x: number, y: number, words: string, data: GanttE39gData, options: { color?: string; size?: number; original?: string } = {}): ExElement {
    const el = text(id, x, y, words, {
      fontSize: options.size ?? SMALL_FONT_SIZE,
      font: this.font,
      color: options.color ?? GREY,
      locked: true,
      originalText: options.original ?? words,
      customData: tag(data),
    });
    this.elements.push(el);
    return el;
  }

  shade(id: string, from: number, to: number, y: number, height: number) {
    const [a, b] = [this.x(from), this.x(to)];
    if (b > a) this.elements.push(rectangle(elementIds.grid(id), a, y, b - a, height, { fill: SHADE, stroke: "transparent", locked: true, customData: tag({ kind: "grid" }) }));
  }

  /** The days and hours above the chart, and their lines down it. */
  header(left: number, bottom: number) {
    const { knots, quiet, pxPerHour } = this.axis;
    const [from, to] = [knots[0][0], knots.at(-1)![0]];
    const isQuiet = (m: number) => quiet.some(([a, b]) => m >= a && m < b);
    const step = pxPerHour >= 50 ? 1 : pxPerHour >= 30 ? 2 : pxPerHour >= 20 ? 3 : 6;
    let dayRight = -Infinity;
    let hourRight = -Infinity;
    for (let day = dayOf(from); day * DAY < to; day++) {
      if (day * DAY > from) this.elements.push(upright(elementIds.grid(`day:${day}`), this.x(day * DAY), -72, bottom + 72, { color: DAY_LINE, locked: true, customData: tag({ kind: "grid" }) }));
      // The day's name goes where its busy hours start, or, with none or no room there, where it begins,
      // in as many words as fit before the next day.
      const begins = Math.max(from, day * DAY);
      const next = Math.min(to, (day + 1) * DAY);
      let first = begins;
      while (first < next && isQuiet(first)) first += HOUR;
      const full = dayLabel(day);
      const names = [...(isWeekend(day) ? [`${full} · weekend`] : []), full, full.slice(0, -4)];
      const fits = (first < next ? [first, begins] : [begins]).flatMap((m) =>
        names.map((name) => ({ name, x: this.x(m) + 6 })).filter(({ name, x }) => x > dayRight && x + estimateTextWidth(name, 20, this.font) < (next < to ? this.x(next) : Infinity)),
      );
      if (fits.length) {
        const name = this.label(elementIds.grid(`day-name:${day}`), fits[0].x, -70, fits[0].name, { kind: "grid" }, { color: INK, size: 20 });
        dayRight = name.x + name.width + 16;
      }
      for (let m = Math.max(from, day * DAY); m < Math.min(to, (day + 1) * DAY); m += HOUR) {
        if (((m / HOUR) % 24) % step || isQuiet(m)) continue;
        const x = this.x(m);
        if (x < hourRight) continue;
        const hour = this.label(elementIds.grid(`hour:${m}`), x + 3, -28, clock(m), { kind: "grid" }, { size: 14 });
        hourRight = x + hour.width + 12;
        this.elements.push(upright(elementIds.grid(`hour-line:${m}`), x, -8, bottom + 8, { color: FAINT, locked: true, customData: tag({ kind: "grid" }) }));
      }
    }
    this.elements.push({ ...line(elementIds.timeline, left, 0, this.right - left, { color: INK, locked: true, customData: tag({ kind: "timeline", knots }) }), strokeWidth: 2 });
    this.elements.push(upright(elementIds.grid("now"), this.x(this.now), -8, bottom + 8, { color: NOW, dashed: true, width: 2, locked: true, customData: tag({ kind: "grid" }) }));
    this.label(elementIds.grid("now-name"), this.x(this.now) + 4, bottom + 6, "Now", { kind: "grid" }, { color: NOW });
  }

  /** The title, when the plan finishes, and what the colours and marks mean. */
  title(left: number) {
    const { board, view } = this;
    const data: GanttE39gData = {
      kind: "title",
      template: "gantt",
      view,
      now: board.now,
      ...(board.font ? { font: board.font } : {}),
      ...(board.groups ? { groups: board.groups } : {}),
      ...(board.calendar ? { calendar: board.calendar } : {}),
    };
    this.elements.push(text(elementIds.title, left, -236, board.title, { fontSize: 36, font: this.font, customData: tag(data) }));
    const finish = finishOf(board, this.placed);
    if (finish) this.label(elementIds.legend("finish"), left, -182, finishLine(finish), { kind: "legend" }, { color: INK });

    const y = -140;
    let x = left;
    const add = (key: string, label: string, mark?: (cx: number) => ExElement) => {
      if (mark) {
        this.elements.push(mark(x + 14));
        x += 36;
      }
      x += this.label(elementIds.legend(`${key}-label`), x, y, label, { kind: "legend" }).width + 30;
    };
    const legend = { locked: true, customData: tag({ kind: "legend" }) };
    const swatch = (key: string, fill: string) => (cx: number) => rectangle(elementIds.legend(key), cx - 14, y, 28, 20, { fill, stroke: "transparent", ...legend });
    add("go", "Can start now", swatch("go", FILLS.go));
    add("blocked", "Waits on something", swatch("blocked", FILLS.blocked));
    if (board.tasks.some((t) => t.status === "done")) add("done", "Done", swatch("done", FILLS.done));
    if (board.tasks.some((t) => t.status === "doing")) add("doing", "In progress", (cx) => dot(elementIds.legend("doing"), cx, y + 10, DOING_DOT, legend.customData, true));
    if (board.tasks.some((t) => t.notBefore && t.status !== "done")) add("pin", "Starts no earlier (delete to unpin)", (cx) => dot(elementIds.legend("pin"), cx, y + 10, PIN, legend.customData, true));
    const mark = (key: string, fill: string) => (cx: number): ExElement =>
      view === "bars"
        ? { ...rectangle(elementIds.legend(key), cx - 11, y - 1, 22, 22, { fill, ...legend }), type: "diamond", strokeWidth: 1 }
        : { ...rectangle(elementIds.legend(key), cx - 14, y, 28, 20, { fill, ...legend }), strokeWidth: 1 };
    if (board.tasks.some((t) => t.kind === "decision")) add("decision", "Decision", mark("decision", PAPER));
    if (board.tasks.some((t) => t.kind === "goal")) add("goal", "Goal", mark("goal", GOAL));
    if (view === "lanes" && Object.keys(board.calendar ?? {}).length) add("off", "Outside their hours", swatch("off", SHADE));
    else if (view === "bars" && this.axis.quiet.length) add("off", "Quiet hours, drawn narrower", swatch("off", SHADE));
  }

  /**
   * Draw a task's place in time: a bar for each sitting, a diamond (bars view) or a flag with its words in it
   * (lanes view) for a decision or goal, with a dot when it's in progress and a pin when it has one.
   */
  task(task: GanttTask, y: number, flag?: { words: string; width: number; height: number; pole: number }): ExElement[] {
    const { L } = this;
    const { sittings } = this.placed.get(task.id)!;
    const st = this.graph.readiness(task.id);
    const fill = task.kind === "goal" && st !== "done" ? GOAL : FILLS[st];
    const start = this.x(sittings[0][0]);
    const kept: KeptFields = {
      ...(task.groups && Object.keys(task.groups).length ? { groups: task.groups } : {}),
      ...(task.kind ? { kind: task.kind } : {}),
      ...(task.finished ? { finished: task.finished } : {}),
      ...(task.split ? { split: true } : {}),
      ...(task.filler ? { filler: true } : {}),
      ...(task.data ? { data: task.data } : {}),
    };
    const diamond = Boolean(task.kind) && !flag;
    const barWidth = ([a, b]: [number, number]) => Math.max(L.minBarWidth, Math.round((this.x(b) - this.x(a)) * 10) / 10);
    const width = flag?.width ?? (diamond ? L.diamond : barWidth(sittings[0]));
    const height = flag?.height ?? (diamond ? L.diamond : L.barHeight);
    const origin = diamond ? width / 2 : 0;
    const top = diamond ? y - (L.diamond - L.barHeight) / 2 : y;
    const out = this.arrowsOut.get(task.id);
    const leftOff = (task.blocks ?? []).filter((to) => !out?.includes(to));
    const drawn: DrawnTask = {
      x: start - origin,
      y: top,
      width,
      origin,
      fill,
      estimate: task.estimate,
      ...(task.notBefore && st !== "done" ? { notBefore: task.notBefore } : {}),
      readiness: st,
      ...(out ? { blocks: out } : {}),
      ...(leftOff.length ? { leftOff } : {}),
    };
    const first = rectangle(elementIds.task(task.id), drawn.x, top, width, height, { fill, stroke: task.kind ? INK : "transparent", customData: tag({ kind: "task", id: task.id, task: kept, drawn }) });
    first.strokeWidth = 1;
    first.boundElements = [];
    if (diamond) first.type = "diamond";
    const own = [first];
    let last = first;
    if (flag) {
      const label = text(elementIds.taskText(task.id), first.x + 10, 0, flag.words, {
        fontSize: SMALL_FONT_SIZE,
        font: this.font,
        containerId: first.id,
        width: width - 20,
        originalText: task.text,
        color: st === "done" ? GREY : fill === GOAL ? "#ffffff" : INK,
        customData: tag({ kind: "task-text", task: task.id }),
      });
      label.y = top + (height - label.height) / 2;
      first.boundElements.push({ type: "text", id: label.id });
      own.push(label, upright(elementIds.taskPole(task.id), start, top + height, flag.pole - top - height, { color: INK, customData: tag({ kind: "task-pole", task: task.id }) }));
    } else if (!diamond)
      sittings.slice(1).forEach((s, i) => {
        last = rectangle(elementIds.sitting(task.id, i + 2), this.x(s[0]), top, barWidth(s), height, { fill, stroke: "transparent", customData: tag({ kind: "sitting", task: task.id, x: this.x(s[0]), width: barWidth(s) }) });
        last.boundElements = [];
        own.push(last);
      });
    if (st === "done") for (const e of own) e.opacity = DONE_OPACITY;
    // Marks sit on the corners: in progress at the top right, a pin at the top left.
    if (this.graph.isDoing(task.id)) own.push(dot(elementIds.taskDot(task.id), first.x + (diamond ? width * 0.75 : width), diamond ? top + height * 0.25 : top, DOING_DOT, tag({ kind: "task-dot", task: task.id })));
    if (drawn.notBefore) own.push(dot(elementIds.taskPin(task.id), first.x + (diamond ? width * 0.25 : 0), diamond ? top + height * 0.25 : top, PIN, tag({ kind: "task-pin", task: task.id })));
    this.shapes.set(task.id, { first, last });
    return own;
  }

  /** A task's words as free text, wrapped as given but holding the unwrapped words. */
  words(task: GanttTask, x: number, y: number, wrapped: string): ExElement {
    return text(elementIds.taskText(task.id), x, y, wrapped, {
      fontSize: SMALL_FONT_SIZE,
      font: this.font,
      originalText: task.text,
      color: this.graph.isDone(task.id) ? GREY : INK,
      customData: tag({ kind: "task-text", task: task.id }),
    });
  }

  note(words: string, wrapped: string, x: number, y: number, near?: string): ExElement {
    const el = text(elementIds.note(this.noteCount++), x, y, wrapped, { fontSize: SMALL_FONT_SIZE, font: this.font, color: GREY, originalText: words, customData: tag({ kind: "note", ...(near ? { near } : {}) }) });
    this.elements.push(el);
    return el;
  }

  /** Put a task's elements in one group, when there is more than one, and on the drawing. */
  push(task: GanttTask, own: ExElement[]) {
    if (own.length > 1) for (const e of own) e.groupIds = [elementIds.taskGroup(task.id)];
    this.elements.push(...own);
  }

  /** The arrows, shortest first, each keeping clear of the tasks and of the arrows before it. */
  arrows(boxes: Box[]) {
    const { view } = this;
    const edges = this.graph.drawnEdges().map((e) => ({ ...e, a: this.shapes.get(e.from)!.last, b: this.shapes.get(e.to)!.first }));
    const mid = (el: ExElement) => el.y + el.height / 2;
    // Arrows into one task enter at different heights, except at a diamond, which has one point there.
    const share = new Map<string, number>();
    for (const [to, { first }] of this.shapes) {
      const into = edges.filter((e) => e.to === to).sort((p, q) => mid(p.a) - mid(q.a) || p.a.x - q.a.x);
      into.forEach((e, i) => share.set(`${e.from}\u0000${to}`, first.type === "diamond" ? 0.5 : (i + 0.5) / into.length));
    }
    const far = (e: (typeof edges)[number]) => Math.abs(e.b.x - e.a.x - e.a.width) + Math.abs(mid(e.b) - mid(e.a));
    const router = new Router(boxes);
    const gap = 4;
    const kindOf = new Map(this.board.tasks.map((t) => [t.id, t]));
    for (const e of [...edges].sort((p, q) => far(p) - far(q))) {
      const { a, b } = e;
      const right = a.x + a.width;
      const isFlag = view === "lanes" && kindOf.get(e.from)!.kind;
      // Where it can leave from along the top and bottom: near the end of a bar, near the start of a flag, or a diamond's points.
      const places =
        a.type === "diamond" ? [a.x + a.width / 2] : isFlag ? [10, 18, 26, 34].map((d) => a.x + d) : // Straight above or below where it goes in comes first: that way needs only one turn.
            [b.x - gap - LEAD, ...[6, 14, 22, 30].map((d) => right - Math.min(d, a.width / 2))].filter((x, i, all) => x >= a.x + 3 && x <= right - 3 && all.indexOf(x) === i);
      const exits: Exit[] = [
        ...places.map((x): Exit => ({ at: [x, a.y + a.height + gap], out: [x, a.y + a.height + gap + 8] })),
        { at: [right + gap, mid(a)], out: [right + gap + 8, mid(a)] },
        ...places.map((x): Exit => ({ at: [x, a.y - gap], out: [x, a.y - gap - 8] })),
      ];
      const at = share.get(`${e.from}\u0000${e.to}`)!;
      const points = router.route(exits, [b.x - gap, b.y + b.height * at]);
      const id = elementIds.blocks(e.from, e.to);
      // In lanes, order within a lane mostly speaks for itself, so its arrows stay in the background.
      const [from, to] = [kindOf.get(e.from)!, kindOf.get(e.to)!];
      const quiet = view === "lanes" && !from.kind && !to.kind && ownerOf(from) === ownerOf(to);
      const el = elbowArrow(
        id,
        points,
        { elementId: a.id, fixedPoint: [(points[0][0] - a.x) / a.width, (points[0][1] - a.y) / a.height], gap },
        { elementId: b.id, fixedPoint: [-gap / b.width, at], gap },
        { color: quiet ? GREY : INK, customData: tag({ kind: "blocks" }) },
      );
      el.strokeWidth = quiet ? 1 : 2;
      this.elements.push(el);
      a.boundElements!.push({ type: "arrow", id });
      b.boundElements!.push({ type: "arrow", id });
    }
  }
}

/** One row per task, in file order, with the task list on the left. */
function drawBars(d: Drawing): Chart {
  const { board, L } = d;
  const C = L.list;
  const ownerLabel = new Map(lanesOf(board).map((l) => [l.id, l.label]));
  let y = 0;
  const rows = board.tasks.map((task) => {
    const words = d.wrap(task.text, C.textWidth);
    const who = d.wrap(ownerLabel.get(ownerOf(task) ?? NO_OWNER) ?? "", C.whoWidth);
    const notes = (d.notes.get(task.id) ?? []).map((n) => ({ n, wrapped: d.wrap(n, C.textWidth) }));
    const lines = textHeight(words, SMALL_FONT_SIZE) + notes.reduce((s, n) => s + textHeight(n.wrapped, SMALL_FONT_SIZE) + 2, 0);
    const height = Math.max(L.minRowHeight, lines + 26, textHeight(who, SMALL_FONT_SIZE) + 26);
    const row = { task, words, who, notes, y, height };
    y += height;
    return row;
  });
  const bottom = Math.max(y, L.minRowHeight);
  d.title(C.left);
  d.axis.quiet.forEach(([a, b], i) => d.shade(`quiet:${i}`, a, b, 0, bottom));
  d.header(C.left, bottom);
  for (const [key, x, words] of [["task", C.left, "Task"], ["who", C.who, "Who"], ["takes", C.takes, "Takes"], ["ends", C.ends, "Ends"]] as const) d.label(elementIds.grid(`column:${key}`), x, -28, words, { kind: "grid" });

  // Past a week, the day of the week alone could be any of several.
  const long = Math.max(...[...d.placed.values()].map((p) => p.end), d.now) - d.now > 6 * DAY;
  const ends = (m: number) => `${long ? dayLabel(dayOf(m)).slice(4) : dayLabel(dayOf(m)).slice(0, 3)} ${clock(m)}`;
  const boxes: Box[] = [];
  for (const { task, words, who, notes, y: top, height } of rows) {
    d.elements.push(line(elementIds.grid(`row:${task.id}`), C.left, top + height, d.right - C.left, { color: FAINT, locked: true, customData: tag({ kind: "grid" }) }));
    const label = d.words(task, C.left, top + 13, words);
    d.elements.push(label);
    let noteY = top + 13 + label.height + 2;
    for (const n of notes) noteY += d.note(n.n, n.wrapped, C.left, noteY, task.id).height + 2;
    d.label(elementIds.grid(`who:${task.id}`), C.who, top + 13, who, { kind: "grid" });
    d.label(elementIds.grid(`takes:${task.id}`), C.takes, top + 13, formatEstimate(parseEstimate(task.estimate)!), { kind: "grid" });
    d.label(elementIds.grid(`ends:${task.id}`), C.ends, top + 13, ends(d.placed.get(task.id)!.end), { kind: "grid" });
    const own = d.task(task, top + 23 - L.barHeight / 2);
    d.push(task, own);
    boxes.push(...own.filter((e) => e.type !== "ellipse"));
  }
  return { left: C.left, bottom, boxes };
}

/** One lane per owner, with decisions and goals as flags on a rail above them. */
function drawLanes(d: Drawing): Chart {
  const { board, L } = d;
  const left = -L.laneLabelWidth;
  const startX = (t: GanttTask) => d.x(d.placed.get(t.id)!.start);
  const byStart = (a: GanttTask, b: GanttTask) => startX(a) - startX(b);

  // Flags: each goes on the highest level where neither it nor its pole meets an earlier flag.
  const levels: { right: number; height: number; y: number }[] = [];
  const flags = board.tasks
    .filter((t) => t.kind)
    .sort(byStart)
    .map((task) => {
      const words = d.wrap(task.text, L.flagWidth - 20);
      const width = Math.ceil(d.widthOf(words)) + 20;
      const height = textHeight(words, SMALL_FONT_SIZE) + 12;
      const notes = (d.notes.get(task.id) ?? []).map((n) => ({ n, wrapped: d.wrap(n, L.flagWidth - 20) }));
      const room = height + notes.reduce((s, n) => s + textHeight(n.wrapped, SMALL_FONT_SIZE) + 4, 0);
      const x = startX(task);
      let level = levels.length;
      while (level > 0 && levels[level - 1].right < x - L.itemGap) level--;
      if (level === levels.length) levels.push({ right: 0, height: 0, y: 0 });
      levels[level].right = x + Math.max(width, ...notes.map((n) => d.widthOf(n.wrapped) + 10));
      d.right = Math.max(d.right, levels[level].right + 20);
      levels[level].height = Math.max(levels[level].height, room);
      return { task, words, width, height, notes, level };
    });
  let rail = flags.length ? 18 : 0;
  for (const level of levels) {
    level.y = rail;
    rail += level.height + 18;
  }

  // Lanes: tasks whose bars and words don't meet share a sub-row.
  let y = rail;
  const lanes = lanesOf(board).map((lane) => {
    const rows: { taken: [number, number][]; words: number; notes: number; y: number }[] = [];
    const items = board.tasks
      .filter((t) => !t.kind && (ownerOf(t) ?? NO_OWNER) === lane.id)
      .sort(byStart)
      .map((task) => {
        const spans = d.placed.get(task.id)!.sittings.map(([a, b]): [number, number] => [d.x(a), Math.max(d.x(b), d.x(a) + L.minBarWidth)]);
        const width = Math.max(L.wordsWidth, spans[0][1] - spans[0][0]);
        const words = d.wrap(task.text, width);
        const notes = (d.notes.get(task.id) ?? []).map((n) => ({ n, wrapped: d.wrap(n, width) }));
        spans[0][1] = Math.max(spans[0][1], spans[0][0] + Math.max(d.widthOf(words), ...notes.map((n) => d.widthOf(n.wrapped))));
        let row = rows.find((r) => spans.every(([a, b]) => r.taken.every(([p, q]) => b + L.itemGap <= p || a - L.itemGap >= q)));
        if (!row) rows.push((row = { taken: [], words: 0, notes: 0, y: 0 }));
        row.taken.push(...spans);
        d.right = Math.max(d.right, spans[0][1] + 20);
        row.words = Math.max(row.words, textHeight(words, SMALL_FONT_SIZE));
        row.notes = Math.max(row.notes, notes.reduce((s, n) => s + textHeight(n.wrapped, SMALL_FONT_SIZE) + 4, 0));
        return { task, words, notes, row };
      });
    const top = y;
    y += L.lanePadding;
    for (const row of rows) {
      row.y = y;
      y += row.words + 4 + L.barHeight + row.notes + L.subRowGap;
    }
    y = Math.max(y - (rows.length ? L.subRowGap : 0) + L.lanePadding, top + 90);
    return { ...lane, items, top, height: y - top };
  });
  const bottom = y;

  d.title(left);
  const [from, to] = [d.axis.knots[0][0], d.axis.knots.at(-1)![0]];
  for (const lane of lanes) {
    d.elements.push(rectangle(elementIds.lane(lane.id), left, lane.top, d.right - left, lane.height, { stroke: "transparent", locked: true, customData: tag({ kind: "lane", id: lane.id === NO_OWNER ? null : lane.id }) }));
    const worker = board.calendar && Object.hasOwn(board.calendar, lane.id) ? board.calendar[lane.id] : undefined;
    let at = from;
    workingHours(worker, from, to).concat([[to, to]]).forEach(([a, b], i) => {
      if (worker) d.shade(`off:${lane.id}:${i}`, at, a, lane.top, lane.height);
      at = b;
    });
  }
  d.header(left, bottom);
  if (flags.length) d.label(elementIds.grid("rail-name"), left + 12, 18, d.wrap("Decisions and goals", L.laneLabelWidth - 24), { kind: "grid" }, { color: INK });
  lanes.forEach((lane, i) => {
    if (i > 0 || flags.length) d.elements.push(line(elementIds.grid(`lane:${lane.id}`), left, lane.top, d.right - left, { color: LANE_LINE, dashed: true, locked: true, customData: tag({ kind: "grid" }) }));
    const name = d.label(elementIds.laneLabel(lane.id), left + 12, lane.top + 18, d.wrap(lane.label, L.laneLabelWidth - 30, 20), { kind: "lane-label", lane: lane.id === NO_OWNER ? null : lane.id }, { color: lane.id === NO_OWNER ? GREY : INK, size: 20, original: lane.label });
    const todo = board.tasks.filter((t) => t.status !== "done" && (ownerOf(t) ?? NO_OWNER) === lane.id).reduce((s, t) => s + parseEstimate(t.estimate)!, 0);
    if (todo) d.label(elementIds.grid(`todo:${lane.id}`), left + 12, lane.top + 22 + name.height, `${formatEstimate(todo)} to go`, { kind: "grid" });
  });

  const boxes: Box[] = [];
  for (const lane of lanes)
    for (const { task, words, notes, row } of lane.items) {
      const barY = row.y + row.words + 4;
      const own = d.task(task, barY);
      const label = d.words(task, own[0].x, barY - 4 - textHeight(words, SMALL_FONT_SIZE), words);
      d.push(task, [own[0], label, ...own.slice(1)]);
      boxes.push(label, ...own.filter((e) => e.type !== "ellipse"));
      let noteY = barY + L.barHeight + 4;
      for (const n of notes) {
        const el = d.note(n.n, n.wrapped, own[0].x, noteY, task.id);
        boxes.push(el);
        noteY += el.height + 4;
      }
    }
  for (const { task, words, width, height, notes, level } of flags) {
    const top = levels[level].y;
    const own = d.task(task, top, { words, width, height, pole: rail });
    d.push(task, own);
    boxes.push(own[0]);
    let noteY = top + height + 4;
    for (const n of notes) {
      const el = d.note(n.n, n.wrapped, own[0].x + 10, noteY, task.id);
      boxes.push(el);
      noteY += el.height + 4;
    }
  }
  return { left, bottom, boxes };
}

/** Turn a gantt board file into an Excalidraw drawing. `view` overrides the board's own. */
export function draftGantt(board: GanttBoard, options: { view?: GanttView } = {}): ExScene {
  const view = options.view ?? board.view ?? DEFAULT_VIEW;
  const d = new Drawing(board, view);
  const { left, bottom, boxes } = view === "bars" ? drawBars(d) : drawLanes(d);
  d.arrows(boxes);

  // Loose notes sit far enough below the board not to read as any task's note.
  let y = bottom + LAYOUT.noteDistance + 40;
  for (const n of board.notes ?? []) if (!n.near) y += d.note(n.text, d.wrap(n.text, 440), left, y).height + 12;

  return scene(d.elements, d.font, {
    viewBackgroundColor: PAPER,
    currentItemBackgroundColor: FILLS.go,
    currentItemFillStyle: "solid",
    currentItemRoundness: "sharp",
  });
}

const finishLine = ({ task, end }: { task: GanttTask; end: number }) => (task.kind === "goal" ? `Goal: ${task.text}, ${when(end)}` : `Finishes ${when(end)}`);

/** What `e39g draft` prints about a board: when it finishes, what can start, tasks split for lack of a long enough stretch, and arrows left off. */
export function describeBoard(board: GanttBoard): string[] {
  const graph = new Graph(board.tasks);
  const placed = schedule(board);
  const words = new Map(board.tasks.map((t) => [t.id, t.text]));
  const finish = finishOf(board, placed);
  const lines = finish ? [finishLine(finish)] : [];
  lines.push(`Can start now: ${graph.canStart().map((id) => words.get(id)).join("; ") || "nothing"}`);
  for (const t of board.tasks) {
    const { sittings } = placed.get(t.id)!;
    if (!t.split && sittings.length > 1) lines.push(`Split into ${sittings.length} sittings, because no stretch of its owner's hours holds all ${t.estimate}: "${t.text}"`);
  }
  for (const e of graph.edges) if (e.implied) lines.push(`Implied, so not drawn: "${words.get(e.from)}" blocks "${words.get(e.to)}" already follows from other arrows.`);
  for (const e of graph.doneBeforeBlocker()) lines.push(`Done before its blocker, so the arrow isn't drawn: "${words.get(e.to)}" is done, but "${words.get(e.from)}", which blocks it, isn't.`);
  return lines;
}
