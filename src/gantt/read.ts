import { findLoop, Graph, type Readiness } from "../dependencies/graph.js";
import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { addedId, shapeCode } from "../kanban/ids.js";
import { cardColorOf, isGreyFill } from "../kanban/palette.js";
import { minuteAt, type Knot } from "./axis.js";
import { elementIds, LAYOUT, type DrawnTask, type GanttE39gData, type KeptFields } from "./draft.js";
import { finishOf, schedule, workingHours } from "./schedule.js";
import { BoardFileError, DEFAULT_VIEW, OWNER, ownerOf, type GanttBoard, type GanttNote, type GanttTask, type TaskStatus } from "./schema.js";
import { formatEstimate, formatTime, HOUR, parseEstimate, parseTime, when } from "./time.js";

export type Change =
  | { type: "title-changed"; from: string; to: string }
  | { type: "task-added"; task: string; text: string; estimate: string; owner?: string }
  | { type: "task-removed"; task: string; text: string }
  | { type: "task-edited"; task: string; from: string; to: string }
  | { type: "task-regrouped"; task: string; text: string; field: string; from?: string; to?: string }
  | { type: "status-changed"; task: string; text: string; from?: TaskStatus; to?: TaskStatus }
  | { type: "estimate-changed"; task: string; text: string; from: string; to: string }
  | { type: "not-before-changed"; task: string; text: string; from?: string; to?: string }
  | { type: "blocks-added"; from: string; to: string }
  | { type: "blocks-removed"; from: string; to: string }
  | { type: "note-added"; text: string; near?: string }
  | { type: "note-removed"; text: string; near?: string }
  | { type: "note-moved"; text: string; from?: string; to?: string };

export interface ReadResult {
  board: GanttBoard;
  /** What changed since `previous`; null when there was no previous board file. */
  changes: Change[] | null;
  /** Things on the drawing that e39g could not read with certainty, or that mean nothing. */
  warnings: string[];
  /** What the changes mean for the plan: when it finishes, what can start now, what became blocked. */
  meaning: string[];
  /** When the arrows now form a loop: the tasks in it, in order. The board file must not be written then. */
  loop: string[] | null;
}

const SHAPES = new Set(["rectangle", "ellipse", "diamond"]);
/** What a decision added on the drawing is given: a diamond or flag has no length to read. */
const NEW_DECISION = 15;
/** Dropped places are rounded to this many minutes, since nobody drags to the minute. */
const DRAG_STEP = 15;
/** A drag this short is taken for a slip of the hand, and one this short while changing lanes too. */
const SLIP = 6;
const LANE_SLIP = 16;
/** Resized bars are rounded to this many minutes. */
const RESIZE_STEP = 5;
/** How far outside a bar the centre of an in-progress dot may be and still count as on it. */
const DOT_REACH = 14;

const KINDS = new Set<string>(["title", "timeline", "legend", "grid", "lane", "lane-label", "task", "sitting", "task-text", "task-dot", "task-pin", "task-pole", "blocks", "note"] satisfies GanttE39gData["kind"][]);

/** What e39g noted on an element. A card pasted in from another template's board counts as drawn by hand. */
function e39g(el: ExElement): GanttE39gData | undefined {
  const data = el.customData?.e39g as GanttE39gData | undefined;
  if (!data || typeof data !== "object" || !KINDS.has(data.kind)) return undefined;
  return data.kind === "task" && typeof data.drawn?.estimate !== "string" ? undefined : data;
}

const center = (el: ExElement) => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });
const textOf = (el: ExElement) => (el.originalText ?? el.text ?? "").trim();
/** The group a shape moves in; the first is the innermost. */
const groupOf = (el: ExElement) => (el.groupIds as string[] | undefined)?.[0];
const near = (a: number, b: number) => Math.abs(a - b) <= 1;
const round = (value: number, step: number) => Math.round(value / step) * step;
const quote = (words: string[]) => words.map((w) => `"${w}"`).join(", ");

/** Gap between two boxes, 0 if they overlap. `upright` makes gaps up and down count for more. */
function boxDistance(a: ExElement, b: ExElement, upright = 1): number {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(dx, dy * upright);
}

/** How wide an hour is on the time line, outside the quiet hours. */
const hourWidth = (knots: Knot[]) => Math.max(...knots.slice(1).map(([to, x], i) => ((x - knots[i][1]) * HOUR) / (to - knots[i][0])));

/** The task an earlier read made of a shape the person added, if there is one. */
const addedBefore = (previous: GanttBoard | undefined, elementId: string) => previous?.tasks.find((t) => t.id.endsWith(`-${shapeCode(elementId)}`));

/**
 * Alt-dragging a task in Excalidraw moves the old elements and leaves copies, with new ids, in their place.
 * To the person it's the other way round, so give the ids back: what stayed is the old task, and what was
 * dragged is the copy. `wasCalled` has the ids the dragged ones had, by the ones they got.
 */
function swapBackCopies(elements: ExElement[], previous?: GanttBoard): { elements: ExElement[]; wasCalled: Map<string, string> } {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const named = (elementId: string) => addedBefore(previous, elementId)?.id;
  const newId = new Map<string, string>();
  const wasCalled = new Map<string, string>();
  for (const copy of elements) {
    const d = e39g(copy);
    if (d?.kind !== "task") continue;
    const old = byId.get(elementIds.task(d.id));
    if (!old || old === copy || newId.has(old.id) || named(copy.id)) continue;
    const inPlace = (e: ExElement) => near(e.x, d.drawn.x) && near(e.y, d.drawn.y);
    // Once an earlier read has named the dragged one, it stays the copy, wherever the two go from there. In a
    // drawing drafted since, that name is a task of its own.
    const dragged = named(old.id);
    if (!(inPlace(copy) && !inPlace(old)) && !(dragged && !byId.has(elementIds.task(dragged)))) continue;
    const swap = (a: string, b: string) => newId.set(a, b).set(b, a);
    swap(copy.id, old.id);
    wasCalled.set(copy.id, old.id);
    // The words, dots, sittings and pole that were copied along with the bar.
    const partner = (e: ExElement): string | undefined => {
      const p = e39g(e);
      if (!p || !("task" in p) || typeof p.task !== "string" || p.task !== d.id) return undefined;
      if (p.kind === "task-text") return elementIds.taskText(d.id);
      if (p.kind === "task-dot") return elementIds.taskDot(d.id);
      if (p.kind === "task-pin") return elementIds.taskPin(d.id);
      if (p.kind === "task-pole") return elementIds.taskPole(d.id);
      if (p.kind !== "sitting") return undefined;
      return elements.find((o) => o.id.startsWith("e39g:") && (e39g(o) as typeof p | undefined)?.kind === "sitting" && (e39g(o) as typeof p).task === d.id && near((e39g(o) as typeof p).x, p.x))?.id;
    };
    for (const e of elements) {
      const id = partner(e);
      if (!id || e.id === id) continue;
      const was = byId.get(id);
      // In bars, words aren't in the bar's group, so they were copied with it if they are as far apart.
      const together = groupOf(copy) !== undefined ? groupOf(e) === groupOf(copy) : was !== undefined && near(was.x - e.x, old.x - copy.x) && near(was.y - e.y, old.y - copy.y);
      if (together) swap(e.id, id);
    }
  }
  if (!newId.size) return { elements, wasCalled };
  const renamed = <T extends string | null | undefined>(id: T) => (id ? (newId.get(id) ?? id) : id) as T;
  const bind = (b: ExElement["startBinding"]) => (b ? { ...b, elementId: renamed(b.elementId) } : b);
  return {
    elements: elements.map((e) => ({ ...e, id: renamed(e.id), containerId: renamed(e.containerId), startBinding: bind(e.startBinding), endBinding: bind(e.endBinding) })),
    wasCalled,
  };
}

interface Raw {
  task: GanttTask;
  el: ExElement;
  /** How the draft drew it. Left out for a task the person added, copies included. */
  drawn?: DrawnTask;
  /** Where it was dropped, when that says when it may start. */
  dropped?: number;
}

/**
 * Read a gantt drawing back into a board file. With `previous` (the board file the drawing was drafted
 * from, or last read into), also list what changed, and keep each task's data from it.
 */
export function readGantt(sceneValue: unknown, previous?: GanttBoard): ReadResult {
  const file = sceneValue as Partial<ExScene>;
  if (!file || file.type !== "excalidraw" || !Array.isArray(file.elements))
    throw new BoardFileError('This is not an Excalidraw file: it has no "type": "excalidraw" and "elements" list.');

  const warnings: string[] = [];
  const { elements, wasCalled } = swapBackCopies(file.elements.filter((e) => e && !e.isDeleted), previous);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const used = new Set<ExElement>();
  // Everything e39g draws is accounted for except the notes, which are read like any other loose words.
  for (const e of elements) {
    const kind = e39g(e)?.kind;
    if (kind && kind !== "note" && kind !== "task-text") used.add(e);
  }

  // The title, and the board's settings kept on it.
  const titleEl = elements.find((e) => e39g(e)?.kind === "title");
  const titleTag = titleEl && e39g(titleEl);
  const settings = titleTag?.kind === "title" ? titleTag : undefined;
  const title = (titleEl && textOf(titleEl)) || previous?.title || "Untitled plan";
  const now = previous?.now ?? settings?.now;
  if (now === undefined) throw new BoardFileError("This drawing has no title and there is no board file, so there is no telling what time its plan was made for. Undo deleting the title, or name the board file with --board.");
  const nowMinute = parseTime(now)!;
  const calendar = previous ? previous.calendar : settings?.calendar;
  const lanes = elements.flatMap((el) => {
    const d = e39g(el);
    return d?.kind === "lane" ? [{ el, id: d.id }] : [];
  });
  lanes.sort((a, b) => a.el.y - b.el.y);
  // The drawing says how it was drawn; the board file's own view may differ, after draft --view.
  const inBars = settings ? settings.view === "bars" : !lanes.length;

  // The time line, to read places as times.
  const timelineTag = elements.map(e39g).find((d) => d?.kind === "timeline");
  const knots = timelineTag?.kind === "timeline" && timelineTag.knots.length > 1 ? timelineTag.knots : undefined;
  if (!knots) warnings.push("The time line was deleted, so dragged and resized bars couldn't be read as times. Undo deleting it and read again, or draft the board again.");
  /** The working time between two places, in the owner's hours: any hour, for nobody or for an owner without fixed ones. */
  const workBetween = (x1: number, x2: number, owner: string | undefined): number => {
    const [from, to] = [minuteAt(knots!, x1), minuteAt(knots!, x2)];
    const worker = owner !== undefined && calendar && Object.hasOwn(calendar, owner) ? calendar[owner] : undefined;
    // A bar wholly outside those hours still has a length.
    return workingHours(worker, from, to).reduce((sum, [a, b]) => sum + b - a, 0) || to - from;
  };
  /**
   * How much longer a bar was made. With one end still in place, that is the working time the other end
   * passed; a bar that was moved too has only its width to go by.
   */
  const lengthened = (el: ExElement, was: { x: number; width: number }, owner: string | undefined): number => {
    if (near(el.width, was.width)) return 0;
    if (near(el.x, was.x) || near(el.x + el.width, was.x + was.width)) return workBetween(el.x, el.x + el.width, owner) - workBetween(was.x, was.x + was.width, owner);
    return ((el.width - was.width) * HOUR) / hourWidth(knots!);
  };

  // Which shapes are tasks: e39g's own, copies of them, and boxes with words in them.
  const boundTextOf = (shape: ExElement) => elements.find((t) => t.type === "text" && t.containerId === shape.id);
  const isTaskShape = (e: ExElement) => SHAPES.has(e.type) && (!e39g(e) || e39g(e)!.kind === "task");
  const shapes = elements.filter(isTaskShape);
  const isOwn = (e: ExElement) => {
    const d = e39g(e);
    return d?.kind === "task" && e.id === elementIds.task(d.id);
  };
  const ownIds = new Set(shapes.filter(isOwn).map((e) => (e39g(e) as { id: string }).id));
  const prevTasks = new Map(previous?.tasks.map((t) => [t.id, t]));
  const taskIds = new Set<string>();
  const taskOf = new Map<string, string>(); // element id -> task id, for arrows
  const raw: Raw[] = [];
  const typedOnBars: { text: string; el: ExElement }[] = [];

  /** The words of a task e39g drew, or of a copy: its own text element, or for a copy the one copied along with it. */
  const wordsOf = (shape: ExElement, id: string): ExElement | undefined => {
    const own = isOwn(shape) ? byId.get(elementIds.taskText(id)) : undefined;
    if (own) return own;
    const bound = boundTextOf(shape);
    if (bound) return bound;
    const copies = elements.filter((e) => {
      const d = e39g(e);
      return d?.kind === "task-text" && d.task === id && e.id !== elementIds.taskText(id) && !e.containerId && !used.has(e);
    });
    const group = groupOf(shape);
    return copies.find((e) => group !== undefined && groupOf(e) === group) ?? copies.sort((a, b) => boxDistance(a, shape) - boxDistance(b, shape))[0];
  };

  // e39g's own go first, so a copy never takes the words of the task it was copied from.
  for (const shape of [...shapes].sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)))) {
    const d = e39g(shape);
    const tagged = d?.kind === "task" ? d : undefined;
    const label = tagged ? wordsOf(shape, tagged.id) : boundTextOf(shape);
    if (!label && !tagged) continue;
    used.add(shape);
    if (label) used.add(label);
    // A copy keeps the id only when the task it was copied from is gone.
    const keepsId = tagged !== undefined && !taskIds.has(tagged.id) && (isOwn(shape) || !ownIds.has(tagged.id));
    const id = keepsId ? tagged.id : "";
    if (id) taskIds.add(id);
    const bound = boundTextOf(shape);
    if (bound && bound !== label && textOf(bound)) {
      used.add(bound);
      typedOnBars.push({ text: textOf(bound), el: shape });
    }
    let words = label ? textOf(label) : "";
    if (!words && tagged) {
      const original = prevTasks.get(tagged.id)?.text;
      if (keepsId) {
        words = original ?? "(no text)";
        warnings.push(`Task "${original ?? tagged.id}" has no text${original ? ", so its old text was kept" : ""}. To remove a task, delete its bar.`);
      } else {
        // An earlier read has named it already, perhaps after words the original no longer has.
        const readBefore = addedBefore(previous, wasCalled.get(shape.id) ?? shape.id)?.text;
        words = readBefore ?? `Copy of ${original ?? tagged.id}`;
        if (!readBefore) warnings.push(`"${words}" was copied without its words. Give it its own.`);
      }
    } else if (!words) words = "(no text)";

    const before = prevTasks.get(id);
    const kept: KeptFields = before ?? tagged?.task ?? {};
    const task: GanttTask = { id, text: words, estimate: tagged?.drawn.estimate ?? formatEstimate(NEW_DECISION) };
    if (kept.groups) task.groups = { ...kept.groups };
    if (kept.kind) task.kind = kept.kind;
    if (kept.finished) task.finished = kept.finished;
    if (kept.split) task.split = true;
    if (kept.filler) task.filler = true;
    // Data such as an issue number belongs to the original, not to its copies.
    if (kept.data && keepsId) task.data = kept.data;
    raw.push({ task, el: shape, ...(tagged && isOwn(shape) ? { drawn: tagged.drawn } : {}) });
  }

  // In-progress dots. A task's own dot stays its own while it is where the draft put it, or moved from there
  // with its bar, even when the bar was resized away from under it; any other dot counts for the bar it sits on, nearest corner first.
  const dotted = new Set<ExElement>();
  for (const e of elements) {
    const d = e39g(e);
    if (d?.kind !== "task-dot") continue;
    const c = center(e);
    const own = e.id === elementIds.taskDot(d.task) ? raw.find((r) => r.drawn && r.task.id === d.task) : undefined;
    if (own) {
      const { x, y, width, origin } = own.drawn!;
      const [dx, dy] = origin ? [c.x - (x + width * 0.75), c.y - (y + width * 0.25)] : [c.x - (x + width), c.y - y];
      // Where the draft put it, or as far from there as either end of its bar is: then they moved together.
      const { el } = own;
      const withBar = near(dy, el.y - y) && (near(dx, el.x - x) || near(dx, el.x + el.width - x - width));
      if (withBar || (near(dx, 0) && near(dy, 0))) {
        dotted.add(own.el);
        continue;
      }
    }
    const corner = (el: ExElement) => Math.hypot(c.x - (el.x + el.width), c.y - el.y);
    const on = raw
      .map((r) => r.el)
      .filter((el) => c.x >= el.x - DOT_REACH && c.x <= el.x + el.width + DOT_REACH && c.y >= el.y - DOT_REACH && c.y <= el.y + el.height + DOT_REACH)
      .sort((a, b) => corner(a) - corner(b))[0];
    if (on) dotted.add(on);
  }

  const laneOf = (el: ExElement) => {
    const { y } = center(el);
    if (y < lanes[0].el.y) return "rail" as const;
    return lanes.find((l) => y <= l.el.y + l.el.height);
  };
  const sittings = elements.flatMap((el) => {
    const d = e39g(el);
    return d?.kind === "sitting" ? [{ el, ...d, own: el.id.startsWith("e39g:") }] : [];
  });

  const ups: string[] = [];
  const doneMoved: string[] = [];
  const cantBeEarlier: string[] = [];
  const widthless: string[] = [];
  const loneSittings: string[] = [];
  for (const r of raw) {
    const { task, el, drawn } = r;
    const d = e39g(el);
    const tagged = d?.kind === "task" ? d : undefined;
    const as = tagged?.drawn;

    // Who: the lane it is in.
    if (lanes.length) {
      const lane = laneOf(el);
      if (lane === "rail") {
        if (!tagged) task.kind = "decision";
        else if (!task.kind) warnings.push(`"${task.text}" was dragged above the lanes, among the decisions, which doesn't change anything. Drop it in a lane to change its owner.`);
      } else {
        const at = lane ?? lanes.at(-1)!;
        if (!lane) warnings.push(`"${task.text}" is below every lane, so it was put in the last one.`);
        const { [OWNER]: _, ...others } = task.groups ?? {};
        task.groups = at.id === null ? others : { ...others, [OWNER]: at.id };
      }
    } else if (drawn && Math.abs(el.y - drawn.y) > LAYOUT.minRowHeight / 2) ups.push(task.text);
    if (task.groups && !Object.keys(task.groups).length) delete task.groups;
    if (!tagged && el.type === "diamond") task.kind = "decision";

    // Done and in progress. Only a colour that changed counts: a goal is black from the start.
    const fill = String(el.backgroundColor ?? "").toLowerCase();
    const black = task.kind === "goal" && /^#(1e1e1e|000000|000)$/.test(fill);
    const done = as && fill === as.fill ? as.readiness === "done" : isGreyFill(fill) && !black;
    if (done) task.status = "done";
    else if (dotted.has(el)) task.status = "doing";
    if (!done) delete task.finished;

    // How long, and from when.
    const owner = ownerOf(task);
    const mine = !tagged ? [] : sittings.filter((s) => s.task === tagged.id && (drawn ? s.own : groupOf(el) !== undefined && groupOf(s.el) === groupOf(el)));
    const resized = as !== undefined && !near(el.width, as.width);
    const pinBefore = drawn && (drawn.readiness === "done" ? prevTasks.get(task.id)?.notBefore : byId.has(elementIds.taskPin(task.id)) ? drawn.notBefore : undefined);
    if (pinBefore !== undefined) task.notBefore = pinBefore;
    if (!knots) continue;

    // A diamond or a flag shows when a task starts, but its size isn't how long it takes.
    const shapeless = Boolean(tagged ? tagged.task.kind : task.kind);
    if (shapeless) {
      if (resized) widthless.push(task.text);
      if (!tagged) warnings.push(`"${task.text}" is a new decision, so it was given ${task.estimate}. Check that with whoever drew it.`);
    } else if (!tagged) task.estimate = formatEstimate(Math.max(DRAG_STEP, round(workBetween(el.x, el.x + el.width, owner), DRAG_STEP)));
    else {
      // The drawn hours are those of the owner it was drawn with.
      const was = tagged.task.groups?.[OWNER];
      const more = lengthened(el, as!, was) + mine.reduce((sum, s) => sum + lengthened(s.el, s, was), 0);
      if (more) task.estimate = formatEstimate(Math.max(RESIZE_STEP, round(parseEstimate(as!.estimate)! + more, RESIZE_STEP)));
    }

    const middle = el.type === "diamond";
    const start = minuteAt(knots, middle ? center(el).x : el.x);
    if (!drawn) {
      const at = round(start, DRAG_STEP);
      if (!done && at > nowMinute) r.dropped = at;
    } else {
      const wasAt = minuteAt(knots, drawn.x + drawn.origin);
      // Resizing a diamond moves its middle, which isn't a drag.
      const oneEndStayed = resized && shapeless && (near(el.x, drawn.x) || near(el.x + el.width, drawn.x + drawn.width));
      const slip = ownerOf(task) !== tagged!.task.groups?.[OWNER] ? LANE_SLIP : SLIP;
      const moved = !oneEndStayed && Math.abs((middle ? center(el).x : el.x) - drawn.x - drawn.origin) >= slip && Math.abs(start - wasAt) >= DRAG_STEP / 2;
      if (moved && done) doneMoved.push(task.text);
      else if (moved && drawn.readiness === "done") {
        // It isn't done after all, so where it was dropped is when it may start.
        const at = round(start, DRAG_STEP);
        if (at > nowMinute) r.dropped = at;
      }
      else if (moved) {
        const at = round(start, DRAG_STEP);
        if (at > wasAt || (drawn.notBefore && at > nowMinute)) r.dropped = at;
        else if (drawn.notBefore) delete task.notBefore;
        // Pulling only the left end makes a bar longer; it doesn't ask for an earlier start.
        else if (!near(el.x + el.width, drawn.x + drawn.width)) cantBeEarlier.push(task.text);
      } else if (!resized && mine.some((s) => !near(s.el.x, s.x) && !near(s.el.x + s.el.width, s.x + s.width))) loneSittings.push(task.text);
    }
    if (r.dropped !== undefined) task.notBefore = formatTime(r.dropped);
  }

  // New ids, once every kept one is known, then what an arrow can be attached to for each task.
  for (const r of raw) {
    if (!r.task.id) r.task.id = addedId(r.task.text, "task", wasCalled.get(r.el.id) ?? r.el.id, prevTasks.keys(), taskIds);
    taskOf.set(r.el.id, r.task.id);
  }
  for (const e of elements) {
    const d = e39g(e);
    if (d?.kind !== "sitting" && d?.kind !== "task-text" && d?.kind !== "task-dot" && d?.kind !== "task-pin") continue;
    const group = groupOf(e);
    const owner = raw.find((r) => group !== undefined && groupOf(r.el) === group) ?? raw.find((r) => r.drawn && r.task.id === d.task);
    if (owner) taskOf.set(e.id, owner.task.id);
    else taskOf.delete(e.id);
  }

  // A task whose first sitting was deleted but not the others is still there.
  const restored = new Set<string>();
  const lost = new Set<string>();
  for (const s of sittings) {
    const before = prevTasks.get(s.task);
    if (taskIds.has(s.task)) continue;
    if (!before) {
      const words = byId.get(elementIds.taskText(s.task));
      if (s.own) lost.add((words && textOf(words)) || s.task);
      continue;
    }
    taskIds.add(s.task);
    restored.add(s.task);
    raw.push({ task: { ...before }, el: s.el });
    warnings.push(`Only some of the sittings of "${before.text}" were deleted, so it was kept as it was. To remove it, delete all of them.`);
  }
  for (const words of lost) warnings.push(`The first sitting of "${words}" was deleted, and there is no board file to take the task from, so it was removed. Undo deleting it, or name the board file with --board.`);
  for (const s of sittings) if (restored.has(s.task)) taskOf.set(s.el.id, s.task);

  // Arrows: those attached to a task at both ends, and those each bar notes that the draft left off (from
  // done tasks, or implied by others). Any other arrow in the board file was deleted from the drawing.
  const present = new Map<string, { from: string; to: string }>();
  let looseArrows = 0;
  for (const a of elements.filter((e) => e.type === "arrow")) {
    used.add(a);
    for (const t of elements) if (t.type === "text" && t.containerId === a.id) used.add(t);
    const from = a.startBinding ? taskOf.get(a.startBinding.elementId) : undefined;
    const to = a.endBinding ? taskOf.get(a.endBinding.elementId) : undefined;
    if (from && to && from !== to) {
      present.set(`${from}\u0000${to}`, { from, to });
      continue;
    }
    // An arrow the draft drew to a task that was deleted since goes with it.
    const [, wasFrom, wasTo] = /^e39g:blocks:([^:]+):([^:]+)$/.exec(a.id) ?? [];
    if (!wasFrom || (taskIds.has(wasFrom) && taskIds.has(wasTo))) looseArrows++;
  }
  if (looseArrows)
    warnings.push(
      `${looseArrows} arrow${looseArrows > 1 ? "s aren't" : " isn't"} attached to a task at both ends, so ${looseArrows > 1 ? "they were" : "it was"} left out. Drag an arrow's ends onto bars until they snap to attach it.`,
    );
  const leftOff = new Set<string>();
  for (const r of raw) {
    const d = e39g(r.el);
    // A bar that was cut and pasted is a copy by its element's id, but still the same task.
    if (d?.kind === "task" && d.id === r.task.id) for (const to of d.drawn.leftOff ?? []) leftOff.add(`${d.id}\u0000${to}`);
  }
  const blocks = new Map<string, string[]>();
  const addBlock = (from: string, to: string) => {
    const list = blocks.get(from) ?? [];
    if (!list.includes(to)) blocks.set(from, [...list, to]);
  };
  for (const t of previous?.tasks ?? [])
    for (const to of t.blocks ?? []) {
      const key = `${t.id}\u0000${to}`;
      if (taskIds.has(t.id) && taskIds.has(to) && (present.has(key) || leftOff.has(key) || restored.has(t.id) || restored.has(to))) addBlock(t.id, to);
    }
  if (!previous)
    for (const key of leftOff) {
      const [from, to] = key.split("\u0000");
      if (taskIds.has(to)) addBlock(from, to);
    }
  for (const { from, to } of present.values()) addBlock(from, to);

  // Keep the board file's task order; new tasks go after, by row in bars and by time in lanes.
  const prevOrder = new Map(previous?.tasks.map((t, i) => [t.id, i]));
  raw.sort((a, b) => {
    const [pa, pb] = [prevOrder.get(a.task.id), prevOrder.get(b.task.id)];
    if (pa !== undefined || pb !== undefined) return (pa ?? Infinity) - (pb ?? Infinity);
    return inBars ? a.el.y - b.el.y || a.el.x - b.el.x : a.el.x - b.el.x || a.el.y - b.el.y;
  });
  for (const { task } of raw) {
    delete task.blocks;
    const b = blocks.get(task.id);
    if (b) task.blocks = b;
  }
  const tasks = raw.map((r) => r.task);

  // Notes: every other piece of text, and words typed on a bar that has its words elsewhere.
  const bodies = raw.map((r) => ({ id: r.task.id, els: elements.filter((e) => taskOf.get(e.id) === r.task.id) }));
  const distance = (n: ExElement, els: ExElement[], upright?: number) => Math.min(...els.map((e) => boxDistance(n, e, upright)));
  const rowStarts = inBars ? raw.flatMap((r) => (r.drawn ? [{ id: r.task.id, top: r.drawn.y + (r.drawn.origin ? LAYOUT.diamond : LAYOUT.barHeight) / 2 - LAYOUT.minRowHeight / 2 }] : [])).sort((a, b) => a.top - b.top) : [];
  const timeline = elements.find((e) => e39g(e)?.kind === "timeline");
  /** In bars, the task whose row a note is in: other tasks' bars can be nearer. */
  const rowOf = (n: ExElement) => {
    const c = center(n);
    if (!timeline || c.x < timeline.x || c.x > timeline.x + timeline.width) return undefined;
    const last = rowStarts.filter((r) => c.y >= r.top).at(-1);
    return last && c.y < last.top + LAYOUT.noteDistance ? last.id : undefined;
  };
  const noteOf = (n: ExElement): GanttNote => {
    const d = e39g(n);
    const ownId = d?.kind === "note" ? d.near : undefined;
    const own = bodies.find((b) => b.id === ownId);
    // Its task was deleted: whatever is next to it now is there by chance.
    if (ownId && !own) return { text: textOf(n) };
    const row = rowOf(n);
    if (row) return { text: textOf(n), near: row };
    if (own && distance(n, own.els) <= LAYOUT.noteDistance) return { text: textOf(n), near: own.id };
    // Words beside a bar belong to it, even when the next row of bars is a little nearer.
    const [best] = bodies.filter((b) => distance(n, b.els) <= LAYOUT.noteDistance).sort((a, b) => distance(n, a.els, 3) - distance(n, b.els, 3));
    return best ? { text: textOf(n), near: best.id } : { text: textOf(n) };
  };
  const notes: GanttNote[] = elements
    .filter((e) => {
      if (e.type !== "text" || used.has(e) || (e.containerId && byId.has(e.containerId)) || !textOf(e)) return false;
      // The words left behind by a deleted bar aren't a note.
      const d = e39g(e);
      return !(d?.kind === "task-text" && e.id === elementIds.taskText(d.task));
    })
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((n) => {
      used.add(n);
      return noteOf(n);
    });
  for (const n of typedOnBars) notes.push({ text: n.text, near: taskOf.get(n.el.id)! });
  const prevNotes = previous?.notes ?? [];
  const noteRank = (n: GanttNote) => {
    const exact = prevNotes.findIndex((p) => p.text === n.text && p.near === n.near);
    const sameWords = prevNotes.findIndex((p) => p.text === n.text);
    return exact >= 0 ? exact : sameWords >= 0 ? sameWords + 0.5 : Infinity;
  };
  // Not a subtraction: two new notes are both at Infinity, and Infinity - Infinity isn't a number.
  notes.sort((a, b) => (noteRank(a) === noteRank(b) ? 0 : noteRank(a) - noteRank(b)));

  const ignored = elements.filter((e) => !used.has(e) && !(e.type === "text" && (e.containerId || e39g(e)?.kind === "task-text"))).length;
  if (ignored) warnings.push(`${ignored} drawing element${ignored === 1 ? " was" : "s were"} ignored (shapes without text, lines, sketches or images).`);

  const board: GanttBoard = { template: "gantt", title, now, tasks };
  const font = previous ? previous.font : settings?.font;
  if (font) board.font = font;
  // The board file's own view, even when this drawing was drawn the other way with --view.
  const view = previous ? previous.view : settings?.view;
  if (view && (previous || view !== DEFAULT_VIEW)) board.view = view;
  const groups = groupsFor(tasks, previous?.groups ?? settings?.groups, settings?.groups);
  if (groups) board.groups = groups;
  if (calendar) board.calendar = calendar;
  if (notes.length) board.notes = notes;

  if (ups.length) warnings.push(`${quote(ups)} ${ups.length > 1 ? "were" : "was"} dragged up or down, which doesn't change anything: rows follow the order of the board file.`);
  if (doneMoved.length) warnings.push(`${quote(doneMoved)} ${doneMoved.length > 1 ? "are" : "is"} done, so dragging ${doneMoved.length > 1 ? "them" : "it"} left or right doesn't change anything.`);
  if (widthless.length) warnings.push(`${quote(widthless)} ${widthless.length > 1 ? "were" : "was"} resized, but the size of a decision or goal isn't its time, so ${widthless.length > 1 ? "their estimates" : "its estimate"} didn't change.`);
  if (loneSittings.length) warnings.push(`One sitting of ${quote(loneSittings)} was dragged on its own, which doesn't change anything: sittings are worked out from the owner's free hours.`);
  if (cantBeEarlier.length)
    warnings.push(`${quote(cantBeEarlier)} ${cantBeEarlier.length > 1 ? "were" : "was"} dragged earlier, but ${cantBeEarlier.length > 1 ? "they already start" : "it already starts"} as soon as the arrows and the hours allow. To start earlier, change what blocks it, an estimate, the hours, or its place in the board file: earlier tasks get their hours first.`);

  const loop = findLoop(tasks);
  if (loop) {
    const text = new Map(tasks.map((t) => [t.id, t.text]));
    return { board, changes: previous ? diffGantt(previous, board) : null, warnings, meaning: [], loop: loop.map((id) => text.get(id) ?? id) };
  }

  // A pin that changes nothing isn't kept: after dragging a whole chain, only its first task needs one, and
  // the others still follow it when it moves.
  for (const r of raw) {
    if (r.dropped === undefined) continue;
    const pin = r.task.notBefore;
    delete r.task.notBefore;
    if (schedule(board).get(r.task.id)!.start < r.dropped) r.task.notBefore = pin;
  }
  const placed = schedule(board);
  for (const r of raw) {
    const { start } = placed.get(r.task.id)!;
    if (r.dropped !== undefined && start - r.dropped >= DRAG_STEP)
      warnings.push(`"${r.task.text}" was dropped at ${when(r.dropped)}, but it starts ${when(start)}, when what blocks it is done and its owner is free.`);
  }

  // Red and green are worked out from the arrows, so a changed one isn't stored.
  const graph = new Graph(tasks);
  for (const { task, el, drawn } of raw) {
    const fill = String(el.backgroundColor ?? "").toLowerCase();
    if (!drawn || fill === drawn.fill) continue;
    const [color, st] = [cardColorOf(fill), graph.readiness(task.id)];
    if (color === cardColorOf(drawn.fill)) continue;
    if (st === "go" && color === "red") warnings.push(`"${task.text}" is red, but nothing blocking it is left, so it can start. Red and green come from the arrows, so the colour wasn't stored.`);
    if (st === "blocked" && color === "green") warnings.push(`"${task.text}" is green, but something blocking it isn't done, so it's blocked. Red and green come from the arrows, so the colour wasn't stored.`);
  }

  return { board, changes: previous ? diffGantt(previous, board) : null, warnings, meaning: meaningOf(previous, board), loop: null };
}

/** The board's groups, with any value a task has that they lack, such as on a task pasted in from another board. */
function groupsFor(tasks: GanttTask[], groups: GanttBoard["groups"], drawn: GanttBoard["groups"]): GanttBoard["groups"] {
  const out = structuredClone(groups ?? {});
  for (const t of tasks)
    for (const [field, id] of Object.entries(t.groups ?? {})) {
      if (!Object.hasOwn(out, field)) out[field] = [];
      if (!out[field].some((v) => v.id === id)) out[field].push({ id, label: (drawn && Object.hasOwn(drawn, field) ? drawn[field].find((v) => v.id === id)?.label : undefined) ?? id });
    }
  return Object.keys(out).length ? out : undefined;
}

/** List what changed between two board files, in the order a person would read it. */
export function diffGantt(before: GanttBoard, after: GanttBoard): Change[] {
  const changes: Change[] = [];
  if (before.title !== after.title) changes.push({ type: "title-changed", from: before.title, to: after.title });
  const beforeTasks = new Map(before.tasks.map((t) => [t.id, t]));
  const afterTasks = new Map(after.tasks.map((t) => [t.id, t]));
  for (const t of after.tasks) {
    const b = beforeTasks.get(t.id);
    const it = { task: t.id, text: t.text };
    if (!b) {
      const owner = ownerOf(t);
      changes.push({ type: "task-added", ...it, estimate: t.estimate, ...(owner !== undefined ? { owner } : {}) });
      if (t.notBefore) changes.push({ type: "not-before-changed", ...it, to: t.notBefore });
      continue;
    }
    if (b.text !== t.text) changes.push({ type: "task-edited", task: t.id, from: b.text, to: t.text });
    for (const field of new Set([...Object.keys(b.groups ?? {}), ...Object.keys(t.groups ?? {})])) {
      const [from, to] = [b.groups?.[field], t.groups?.[field]];
      if (from !== to) changes.push({ type: "task-regrouped", ...it, field, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) });
    }
    if (b.status !== t.status) changes.push({ type: "status-changed", ...it, ...(b.status ? { from: b.status } : {}), ...(t.status ? { to: t.status } : {}) });
    if (parseEstimate(b.estimate) !== parseEstimate(t.estimate)) changes.push({ type: "estimate-changed", ...it, from: b.estimate, to: t.estimate });
    if (b.notBefore !== t.notBefore) changes.push({ type: "not-before-changed", ...it, ...(b.notBefore ? { from: b.notBefore } : {}), ...(t.notBefore ? { to: t.notBefore } : {}) });
  }
  for (const t of before.tasks) if (!afterTasks.has(t.id)) changes.push({ type: "task-removed", task: t.id, text: t.text });

  const edges = (board: GanttBoard) => new Set(board.tasks.flatMap((t) => (t.blocks ?? []).map((to) => `${t.id}\u0000${to}`)));
  const [was, is] = [edges(before), edges(after)];
  for (const k of is)
    if (!was.has(k)) {
      const [from, to] = k.split("\u0000");
      changes.push({ type: "blocks-added", from, to });
    }
  for (const k of was) {
    const [from, to] = k.split("\u0000");
    if (!is.has(k) && afterTasks.has(from) && afterTasks.has(to)) changes.push({ type: "blocks-removed", from, to });
  }

  const remaining = [...(before.notes ?? [])];
  const added = (after.notes ?? []).filter((n) => {
    const exact = remaining.findIndex((b) => b.text === n.text && b.near === n.near);
    if (exact >= 0) remaining.splice(exact, 1);
    return exact < 0;
  });
  for (const n of added) {
    const moved = remaining.findIndex((b) => b.text === n.text);
    if (moved >= 0) {
      const [b] = remaining.splice(moved, 1);
      changes.push({ type: "note-moved", text: n.text, ...(b.near ? { from: b.near } : {}), ...(n.near ? { to: n.near } : {}) });
    } else changes.push({ type: "note-added", text: n.text, ...(n.near ? { near: n.near } : {}) });
  }
  for (const n of remaining) changes.push({ type: "note-removed", text: n.text, ...(n.near ? { near: n.near } : {}) });
  return changes;
}

/** What the new board means for the plan, compared with the old one. */
function meaningOf(before: GanttBoard | undefined, after: GanttBoard): string[] {
  const lines: string[] = [];
  const graph = new Graph(after.tasks);
  const old = before && new Graph(before.tasks);
  const text = new Map(after.tasks.map((t) => [t.id, t.text]));
  const names = (ids: string[]) => quote(ids.map((id) => text.get(id)!));

  const finish = finishOf(after, schedule(after));
  const was = before && finishOf(before, schedule(before));
  if (finish && finish.end !== was?.end) {
    const what = finish.task.kind === "goal" ? `The goal, "${finish.task.text}",` : "The plan";
    lines.push(was ? `${what} now finishes ${when(finish.end)} instead of ${when(was.end)}.` : `${what} finishes ${when(finish.end)}.`);
  }
  const readinessBefore = (id: string): Readiness | undefined => (old?.ids.includes(id) ? old.readiness(id) : undefined);
  const nowStart = graph.canStart().filter((id) => readinessBefore(id) !== "go");
  const nowBlocked = graph.ids.filter((id) => graph.readiness(id) === "blocked" && readinessBefore(id) !== undefined && readinessBefore(id) !== "blocked");
  if (nowStart.length) lines.push(old ? `Can start now that couldn't before: ${names(nowStart)}.` : `Can start now: ${names(nowStart)}.`);
  if (nowBlocked.length) lines.push(`Now blocked: ${names(nowBlocked)}.`);
  return lines;
}

/** One plain-English line per change, naming tasks by their words. */
export function describeChange(change: Change, board: GanttBoard, before?: GanttBoard): string {
  const taskText = (id: string) => board.tasks.find((t) => t.id === id)?.text ?? before?.tasks.find((t) => t.id === id)?.text ?? id;
  const label = (field: string, id?: string) =>
    id === undefined ? `no ${field}` : (board.groups?.[field]?.find((v) => v.id === id)?.label ?? before?.groups?.[field]?.find((v) => v.id === id)?.label ?? id);
  const statusName = (s?: TaskStatus) => (s === "done" ? "done" : s === "doing" ? "in progress" : "not started");
  const time = (t: string) => when(parseTime(t)!);
  const q = (s: string) => `"${s}"`;
  switch (change.type) {
    case "title-changed":
      return `Renamed the board from ${q(change.from)} to ${q(change.to)}.`;
    case "task-added":
      return `Added the task ${q(change.text)}, ${change.estimate}, for ${label(OWNER, change.owner)}.`;
    case "task-removed":
      return `Removed the task ${q(change.text)}, with its arrows.`;
    case "task-edited":
      return `Changed the task ${q(change.from)} to ${q(change.to)}.`;
    case "task-regrouped":
      return `Moved ${q(change.text)} from ${label(change.field, change.from)} to ${label(change.field, change.to)}.`;
    case "status-changed":
      return `Marked ${q(change.text)} ${statusName(change.to)} (it was ${statusName(change.from)}).`;
    case "estimate-changed":
      return `Changed the estimate of ${q(change.text)} from ${change.from} to ${change.to}.`;
    case "not-before-changed":
      return change.to
        ? `${q(change.text)} now starts no earlier than ${time(change.to)}${change.from ? ` (it was ${time(change.from)})` : ""}.`
        : `${q(change.text)} can now start as soon as possible, instead of no earlier than ${time(change.from!)}.`;
    case "blocks-added":
      return `${q(taskText(change.from))} now blocks ${q(taskText(change.to))}.`;
    case "blocks-removed":
      return `${q(taskText(change.from))} no longer blocks ${q(taskText(change.to))}.`;
    case "note-added":
      return `Added the note ${q(change.text)}${change.near ? ` next to ${q(taskText(change.near))}` : ""}.`;
    case "note-removed":
      return `Removed the note ${q(change.text)}.`;
    case "note-moved":
      return `Moved the note ${q(change.text)} ${change.to ? `next to ${q(taskText(change.to))}` : "away from any task"}.`;
  }
}
