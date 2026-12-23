import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { addedId, shapeCode } from "../kanban/ids.js";
import { elementIds, LAYOUT, RADIUS, type Axis, type End, type ImpactUrgencyE39gData } from "./draft.js";
import { groupOfFill } from "./groups.js";
import { inOrder, ZONES, zoneOf } from "./order.js";
import {
  AXIS_WORDS,
  BoardFileError,
  DEFAULT_EFFORT,
  DEFAULT_STOP_LABEL,
  EFFORTS,
  MAX_AXIS_WORDS,
  type Effort,
  type ImpactUrgencyBoard,
  type ImpactUrgencyGroup,
  type ImpactUrgencyNote,
  type ImpactUrgencyTask,
} from "./schema.js";

type Scores = { impact: number; urgency: number };

export type Change =
  | { type: "title-changed"; from: string; to: string }
  | { type: "axis-reworded"; axis: Axis; end: End; from: string; to: string }
  | ({ type: "task-added"; task: string; text: string; group?: string } & Scores)
  | { type: "task-removed"; task: string; text: string }
  | { type: "task-edited"; task: string; from: string; to: string }
  | { type: "task-moved"; task: string; text: string; from: Scores; to: Scores }
  | { type: "effort-changed"; task: string; text: string; from: Effort; to: Effort }
  | { type: "group-changed"; task: string; text: string; from?: string; to?: string }
  | { type: "stop-moved"; from: number; to: number }
  | { type: "stop-reworded"; from: string; to: string }
  | { type: "stop-added"; after: number }
  | { type: "stop-removed" }
  | { type: "note-added"; text: string; near?: string }
  | { type: "note-removed"; text: string; near?: string }
  | { type: "note-moved"; text: string; from?: string; to?: string };

export interface ReadResult {
  board: ImpactUrgencyBoard;
  /** What changed since `previous`; null when there was no previous board file. */
  changes: Change[] | null;
  /** Things on the drawing that e39g could not read with certainty, or that mean nothing. */
  warnings: string[];
  /** What the changes mean: the new order, and what crossed the stop line. */
  meaning: string[];
}

const SHAPES = new Set(["rectangle", "ellipse", "diamond"]);

function e39g(el: ExElement): ImpactUrgencyE39gData | undefined {
  const data = el.customData?.e39g;
  return data && typeof data === "object" && "kind" in data ? (data as ImpactUrgencyE39gData) : undefined;
}

const center = (el: ExElement) => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });
const textOf = (el: ExElement) => (el.originalText ?? el.text ?? "").trim();
const groupsOf = (el: ExElement) => (Array.isArray(el.groupIds) ? (el.groupIds as string[]) : []);
/**
 * How closely two elements are grouped: 0 when they share the innermost group of both, more for groups
 * put around those, Infinity when they share none. Excalidraw lists an element's groups innermost first.
 */
const groupDistance = (a: ExElement, b: ExElement) =>
  Math.min(...groupsOf(a).map((g, i) => (groupsOf(b).includes(g) ? i + groupsOf(b).indexOf(g) : Infinity)));
/** The items of a list that score lowest, leaving out any that score Infinity. */
const closest = <T>(list: T[], score: (item: T) => number): T[] => {
  const least = Math.min(...list.map(score));
  return least === Infinity ? [] : list.filter((item) => score(item) === least);
};
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Gap between two boxes, 0 if they overlap. */
function boxDistance(a: ExElement, b: ExElement): number {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(dx, dy);
}

/** The effort whose dot is nearest in size. */
const effortOfSize = (el: ExElement): Effort => {
  const r = (el.width + el.height) / 4;
  return EFFORTS.reduce((best, e) => (Math.abs(RADIUS[e] - r) < Math.abs(RADIUS[best] - r) ? e : best));
};

/**
 * Read an impact and urgency drawing back into a board file. With `previous`
 * (the board file the drawing was drafted from, or last read into), also list
 * what changed and what that does to the order.
 */
export function readImpactUrgency(sceneValue: unknown, previous?: ImpactUrgencyBoard): ReadResult {
  const scene = sceneValue as Partial<ExScene>;
  if (!scene || scene.type !== "excalidraw" || !Array.isArray(scene.elements))
    throw new BoardFileError('This is not an Excalidraw file: it has no "type": "excalidraw" and "elements" list.');

  const warnings: string[] = [];
  const elements = scene.elements.filter((e) => e && !e.isDeleted);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const used = new Set<ExElement>();
  for (const e of elements) {
    const kind = e39g(e)?.kind;
    // A task's own words and number go with its dot, so they're spoken for even when the dot is gone.
    if (kind && kind !== "task" && kind !== "note") used.add(e);
  }

  // Title
  const titleEl = elements.find((e) => e39g(e)?.kind === "title");
  const title = (titleEl && textOf(titleEl)) || previous?.title || "Untitled board";
  const titleData = titleEl && e39g(titleEl);
  const font = previous?.font ?? (titleData?.kind === "title" ? titleData.font : undefined);

  // The board's place and size, from its middle lines.
  const middle = (axis: Axis) => elements.find((e) => e.id === elementIds.middle(axis));
  const across = middle("impact");
  const up = middle("urgency");
  const plane = {
    x: across?.x ?? LAYOUT.x,
    y: up?.y ?? LAYOUT.y,
    width: across?.width || LAYOUT.width,
    height: up?.height || LAYOUT.height,
  };

  // The words at the ends of the axes. Words that are the defaults are only written down when the board file had them.
  const axes: NonNullable<ImpactUrgencyBoard["axes"]> = {};
  for (const axis of ["impact", "urgency"] as const)
    for (const end of ["low", "high"] as const) {
      const before = previous?.axes?.[axis]?.[end];
      const el = byId.get(elementIds.axisEnd(axis, end));
      let words = (el && textOf(el)) || before || AXIS_WORDS[axis][end];
      if (words.length > MAX_AXIS_WORDS) {
        warnings.push(`"${words}" is longer than the ${MAX_AXIS_WORDS} characters that fit at the end of an axis, so the old words were kept.`);
        words = before ?? AXIS_WORDS[axis][end];
      }
      if (before !== undefined || words !== AXIS_WORDS[axis][end]) axes[axis] = { ...axes[axis], [end]: words };
    }

  // Groups: the board file's, or without one those in the drawing's key.
  const drawnGroups = elements.flatMap((e): ImpactUrgencyGroup[] => {
    const d = e39g(e);
    return d?.kind === "group" && e.id === elementIds.groupDot(d.id) ? [{ id: d.id, label: d.label, color: d.color }] : [];
  });
  const groups = (previous ? previous.groups : drawnGroups) ?? [];
  // A fill means what the key in the drawing says, even when the board file's groups have changed since. A
  // drawing made before the board file got its groups has no key, so its colours can't change them.
  const showsGroups = groups.length > 0 && drawnGroups.length > 0;
  const keyGroups = drawnGroups.filter((d) => groups.some((g) => g.id === d.id));

  // Tasks: e39g's dots and copies of them, plus shapes with words typed in them.
  const boundTextOf = (shape: ExElement) => elements.find((t) => t.type === "text" && t.containerId === shape.id);
  const shapes = elements.filter((e) => SHAPES.has(e.type) && !used.has(e));
  const isOriginal = (s: ExElement) => {
    const d = e39g(s);
    return d?.kind === "task" && s.id === elementIds.task(d.id);
  };
  const prevTasks = new Map(previous?.tasks.map((t) => [t.id, t]));
  const spotOnBoard = (s: ExElement) => ({ x: center(s).x - plane.x, y: center(s).y - plane.y });
  // Which of a dot and its copies is still the old task. Alt-dragging a dot in Excalidraw leaves a copy with a
  // new element id in the old place and moves the old element, so the one nobody moved comes first, then the
  // old element. One an earlier read already named as an added task stays that task.
  const keepers = new Map<string, ExElement>();
  const rank = (s: ExElement, drawn?: { x: number; y: number }) => {
    const at = spotOnBoard(s);
    return (drawn && Math.abs(at.x - drawn.x) < 1 && Math.abs(at.y - drawn.y) < 1 ? 0 : 2) + (isOriginal(s) ? 0 : 1);
  };
  for (const s of shapes) {
    const d = e39g(s);
    if (d?.kind !== "task" || [...prevTasks.keys()].some((id) => id.endsWith(`-${shapeCode(s.id)}`))) continue;
    const kept = keepers.get(d.id);
    if (!kept || rank(s, d.drawn) < rank(kept, d.drawn)) keepers.set(d.id, s);
  }
  const taskIds = new Set<string>();
  const raw: { task: ImpactUrgencyTask; el: ExElement; label?: ExElement }[] = [];
  const recolored: string[] = [];
  const renumbered: string[] = [];
  const unknownColor: string[] = [];
  let ignoredShapes = 0;
  for (const shape of shapes) {
    const d = e39g(shape);
    const tagged = d?.kind === "task" ? d : undefined;
    const typed = boundTextOf(shape);
    if (!tagged && !typed) {
      ignoredShapes++;
      continue;
    }
    used.add(shape);
    if (typed) used.add(typed);

    let id = "";
    if (tagged && keepers.get(tagged.id) === shape) {
      id = tagged.id;
      taskIds.add(id);
    }
    // The words and number of this task or of a copy of it: the ones grouped most closely with the dot. The
    // person may have put other tasks, or the copy, in a group with it.
    const ofKind = (kind: "task-text" | "task-number") => {
      if (!tagged) return undefined;
      const drawnOne = isOriginal(shape) ? byId.get(kind === "task-text" ? elementIds.taskText(tagged.id) : elementIds.taskNumber(tagged.id)) : undefined;
      const own = elements.filter((e) => {
        const o = e39g(e);
        return o?.kind === kind && o.task === tagged.id;
      });
      const grouped = closest(own, (e) => groupDistance(shape, e));
      return drawnOne && (!grouped.length || grouped.includes(drawnOne)) ? drawnOne : grouped[0];
    };
    const label = ofKind("task-text");
    let words = (label && textOf(label)) || (typed && textOf(typed)) || "";
    if (!words) {
      const before = prevTasks.get(id)?.text;
      words = before ?? "(no text)";
      warnings.push(`Task "${id || "new"}" has no text${before ? ", so its old text was kept" : ""}.`);
    } else if (label && textOf(label) && typed && textOf(typed))
      warnings.push(`"${textOf(typed)}" was typed inside the dot for "${words}", so it was left out. Type next to a dot to leave a note on it.`);

    // Impact and urgency: where the dot's centre is. A dot nobody moved keeps its exact scores,
    // even when the draft had to move it off another dot.
    const { x, y } = spotOnBoard(shape);
    let scores: Scores;
    // Dragging a corner to resize a dot shifts its centre too, so a resized dot that still covers its old place wasn't moved.
    const resized = tagged?.drawn && [shape.width, shape.height].some((side) => Math.abs(side - 2 * tagged.drawn.radius) >= 1);
    const reach = resized ? { x: shape.width / 2, y: shape.height / 2 } : { x: 1, y: 1 };
    if (tagged?.drawn && Math.abs(x - tagged.drawn.x) < reach.x && Math.abs(y - tagged.drawn.y) < reach.y) scores = { impact: tagged.drawn.impact, urgency: tagged.drawn.urgency };
    else {
      const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
      scores = { impact: clamp(100 - (y / plane.height) * 100), urgency: clamp((x / plane.width) * 100) };
      if (x < 0 || x > plane.width || y < 0 || y > plane.height) warnings.push(`"${words}" is outside the board, so it was read as sitting on the nearest edge.`);
    }
    const task: ImpactUrgencyTask = { id, text: words, ...scores };
    // Only a dot's size means effort: a box someone drew is as big as its words need.
    const effort = tagged ? effortOfSize(shape) : DEFAULT_EFFORT;
    if (effort !== DEFAULT_EFFORT) task.effort = effort;
    if (id && resized && (scores.impact !== tagged!.drawn.impact || scores.urgency !== tagged!.drawn.urgency))
      warnings.push(`"${words}" was resized and also moved. Resizing a dot together with its words shifts it, so check that the new scores are meant.`);
    if (tagged?.data && id) task.data = tagged.data;
    raw.push({ task, el: shape, label });

    if (tagged?.drawn && id) {
      if (!showsGroups && shape.backgroundColor !== tagged.drawn.fill) recolored.push(words);
      const number = ofKind("task-number");
      if (number && textOf(number) !== String(tagged.drawn.number)) renumbered.push(words);
    }
  }
  /** The group a dot's or box's fill puts its task in. */
  const groupOf = (el: ExElement, words: string, before?: ImpactUrgencyTask): string | undefined => {
    if (!showsGroups) return before?.group;
    const d = e39g(el);
    const drawn = d?.kind === "task" ? d.drawn : undefined;
    const known = groups.find((g) => g.id === drawn?.group)?.id;
    const stored = before ? before.group : known;
    // A dot still in the colour it was drawn keeps its group, unless the board file no longer has a group with that id.
    if (drawn && el.backgroundColor === drawn.fill) return drawn.group ? (known ?? stored) : undefined;
    const filled = groupOfFill(el.backgroundColor, keyGroups);
    if (filled !== undefined) return filled ?? undefined;
    // A see-through box is how Excalidraw draws one, so it says nothing about the group.
    if (drawn || el.backgroundColor !== "transparent") unknownColor.push(words);
    return stored;
  };
  const taskOf = new Map<ExElement, string>();
  for (const r of raw) {
    if (!r.task.id) r.task.id = addedId(r.task.text, "task", r.el.id, prevTasks.keys(), taskIds);
    taskOf.set(r.el, r.task.id);
    const before = prevTasks.get(r.task.id);
    const group = groupOf(r.el, r.task.text, before);
    if (group) r.task.group = group;
    // A task's data is the agent's, so the board file's wins over the drawing's.
    if (before) {
      if (before.data) r.task.data = before.data;
      else delete r.task.data;
      // A box someone drew doesn't show its effort, so that comes from the board file too.
      if (e39g(r.el)?.kind !== "task" && before.effort) r.task.effort = before.effort;
    }
  }
  const quoted = (list: string[]) => list.map((t) => `"${t}"`).join(", ");
  if (recolored.length) warnings.push(`${quoted(recolored)} changed colour. Black and grey come from the stop line, so the colour wasn't stored.`);
  if (unknownColor.length) warnings.push(`${quoted(unknownColor)} ${plural(unknownColor.length, "has a colour", "have colours")} that no group on this board uses, so the colour wasn't stored.`);
  if (renumbered.length) warnings.push(`The number on ${quoted(renumbered)} was changed. Numbers come from where the dots sit, so it wasn't stored. Drag a dot nearer the top right corner to put it earlier.`);

  // The stop line: how many of the list's rows sit above it.
  let stop: ImpactUrgencyBoard["stop"];
  const stopEl = byId.get(elementIds.stop) ?? elements.find((e) => e39g(e)?.kind === "stop");
  const stopData = stopEl && e39g(stopEl);
  if (stopEl && stopData?.kind === "stop") {
    const rows = elements.filter((e) => e39g(e)?.kind === "list-number");
    const rowsAbove = rows.filter((r) => center(r).y < stopEl.y).length;
    const after = rowsAbove === Math.min(stopData.after, rows.length) ? stopData.after : rowsAbove;
    const labelEl = byId.get(elementIds.stopLabel) ?? elements.find((e) => e39g(e)?.kind === "stop-label");
    const label = (labelEl && textOf(labelEl)) || previous?.stop?.label || DEFAULT_STOP_LABEL;
    stop = { after, ...(previous?.stop?.label !== undefined || label !== DEFAULT_STOP_LABEL ? { label } : {}) };
  }

  // Keep the board file's task order; new tasks go after, first in the order first.
  const known = (previous?.tasks ?? []).flatMap((p) => raw.filter((r) => r.task.id === p.id).map((r) => r.task));
  const tasks = [...known, ...inOrder(raw.map((r) => r.task).filter((t) => !prevTasks.has(t.id)))];

  // Notes: every other piece of text. One grouped with a dot is that task's (the most closely grouped one's); else it's the nearest task's.
  const prevNotes = previous?.notes ?? [];
  const noteRank = (n: ImpactUrgencyNote) => {
    const exact = prevNotes.findIndex((p) => p.text === n.text && p.near === n.near);
    const sameWords = prevNotes.findIndex((p) => p.text === n.text);
    return exact >= 0 ? exact : sameWords >= 0 ? sameWords + 0.5 : Infinity;
  };
  const gap = (n: ExElement, r: (typeof raw)[number]) => Math.min(boxDistance(n, r.el), r.label ? boxDistance(n, r.label) : Infinity);
  const notes: ImpactUrgencyNote[] = elements
    .filter((e) => e.type === "text" && !used.has(e) && !(e.containerId && byId.has(e.containerId)) && textOf(e))
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((n) => {
      used.add(n);
      const d = e39g(n);
      const own = d?.kind === "note" && d.near ? raw.find((r) => r.task.id === d.near) : undefined;
      const grouped = closest(raw, (r) => groupDistance(n, r.el));
      const close = (grouped.length ? grouped : raw).map((r) => ({ r, d: gap(n, r) })).filter((c) => grouped.length || c.d <= LAYOUT.noteDistance);
      const on = close.find((c) => c.r === own)?.r ?? close.sort((a, b) => a.d - b.d)[0]?.r;
      return { text: textOf(n), ...(on ? { near: on.task.id } : {}) };
    })
    .sort((a, b) => {
      const [ra, rb] = [noteRank(a), noteRank(b)];
      return ra === rb ? 0 : ra - rb;
    });

  const arrows = elements.filter((e) => e.type === "arrow" && !used.has(e));
  for (const a of arrows) used.add(a);
  if (arrows.length) warnings.push(`${arrows.length} ${plural(arrows.length, "arrow was", "arrows were")} ignored: arrows mean nothing on this board.`);
  const ignored = elements.filter((e) => !used.has(e) && !(e.type === "text" && e.containerId)).length;
  if (ignored || ignoredShapes) warnings.push(`${ignored} drawing ${plural(ignored, "element was", "elements were")} ignored (shapes without text, lines, sketches or images).`);

  const board: ImpactUrgencyBoard = { template: "impact-urgency", title, ...(font ? { font } : {}), tasks };
  if (Object.keys(axes).length) board.axes = axes;
  if (groups.length) board.groups = groups;
  if (stop) board.stop = stop;
  if (notes.length) board.notes = notes;
  return { board, changes: previous ? diffImpactUrgency(previous, board) : null, warnings, meaning: meaningOf(previous, board) };
}

/** List what changed between two board files, in the order a person would read it. */
export function diffImpactUrgency(before: ImpactUrgencyBoard, after: ImpactUrgencyBoard): Change[] {
  const changes: Change[] = [];
  if (before.title !== after.title) changes.push({ type: "title-changed", from: before.title, to: after.title });
  for (const axis of ["impact", "urgency"] as const)
    for (const end of ["low", "high"] as const) {
      const from = before.axes?.[axis]?.[end] ?? AXIS_WORDS[axis][end];
      const to = after.axes?.[axis]?.[end] ?? AXIS_WORDS[axis][end];
      if (from !== to) changes.push({ type: "axis-reworded", axis, end, from, to });
    }

  const scores = (t: Scores) => ({ impact: t.impact, urgency: t.urgency });
  const beforeTasks = new Map(before.tasks.map((t) => [t.id, t]));
  const afterIds = new Set(after.tasks.map((t) => t.id));
  for (const t of after.tasks) {
    const b = beforeTasks.get(t.id);
    if (!b) {
      changes.push({ type: "task-added", task: t.id, text: t.text, ...(t.group ? { group: t.group } : {}), ...scores(t) });
      continue;
    }
    if (b.text !== t.text) changes.push({ type: "task-edited", task: t.id, from: b.text, to: t.text });
    if (b.impact !== t.impact || b.urgency !== t.urgency) changes.push({ type: "task-moved", task: t.id, text: t.text, from: scores(b), to: scores(t) });
    const [from, to] = [b.effort ?? DEFAULT_EFFORT, t.effort ?? DEFAULT_EFFORT];
    if (from !== to) changes.push({ type: "effort-changed", task: t.id, text: t.text, from, to });
    if (b.group !== t.group) changes.push({ type: "group-changed", task: t.id, text: t.text, ...(b.group ? { from: b.group } : {}), ...(t.group ? { to: t.group } : {}) });
  }
  for (const t of before.tasks) if (!afterIds.has(t.id)) changes.push({ type: "task-removed", task: t.id, text: t.text });

  if (before.stop && !after.stop) changes.push({ type: "stop-removed" });
  else if (!before.stop && after.stop) changes.push({ type: "stop-added", after: after.stop.after });
  else if (before.stop && after.stop) {
    if (before.stop.after !== after.stop.after) changes.push({ type: "stop-moved", from: before.stop.after, to: after.stop.after });
    const [from, to] = [before.stop.label ?? DEFAULT_STOP_LABEL, after.stop.label ?? DEFAULT_STOP_LABEL];
    if (from !== to) changes.push({ type: "stop-reworded", from, to });
  }

  // Notes are matched by their words; the same words near another task is a move.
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

/** What the new board means, compared with the old one: the order, and what crossed the stop line. */
function meaningOf(before: ImpactUrgencyBoard | undefined, after: ImpactUrgencyBoard): string[] {
  const order = inOrder(after.tasks);
  const old = before && inOrder(before.tasks);
  const lines: string[] = [];
  const names = (tasks: ImpactUrgencyTask[]) => tasks.map((t) => `"${t.text}"`).join(", ");
  if (order.length && old?.map((t) => t.id).join() !== order.map((t) => t.id).join()) lines.push(`${old ? "The order is now" : "The order is"}: ${names(order)}.`);
  if (!after.stop || (before && !before.stop)) return lines;
  const label = `"${after.stop.label ?? DEFAULT_STOP_LABEL}"`;
  const top = order.slice(0, after.stop.after);
  if (!before?.stop || !old) return top.length ? [...lines, `Above ${label}: ${names(top)}.`] : lines;
  const oldTop = new Set(old.slice(0, before.stop.after).map((t) => t.id));
  const topIds = new Set(top.map((t) => t.id));
  const rose = top.filter((t) => !oldTop.has(t.id));
  const fell = order.filter((t) => oldTop.has(t.id) && !topIds.has(t.id));
  if (rose.length) lines.push(`Now above ${label}: ${names(rose)}.`);
  if (fell.length) lines.push(`Now below ${label}: ${names(fell)}.`);
  return lines;
}

const EFFORT_WORDS: Record<Effort, string> = { hour: "about an hour", day: "about a day", weeks: "weeks" };

/** One plain-English line per change, naming tasks by their words. */
export function describeChange(change: Change, board: ImpactUrgencyBoard, before?: ImpactUrgencyBoard): string {
  const taskText = (id: string) => board.tasks.find((t) => t.id === id)?.text ?? before?.tasks.find((t) => t.id === id)?.text ?? id;
  const groupLabel = (id: string) => board.groups?.find((g) => g.id === id)?.label ?? before?.groups?.find((g) => g.id === id)?.label ?? id;
  const q = (s: string) => `"${s}"`;
  const count = (n: number) => `${n} ${plural(n, "task", "tasks")}`;
  switch (change.type) {
    case "title-changed":
      return `Renamed the board from ${q(change.from)} to ${q(change.to)}.`;
    case "axis-reworded":
      return `Changed the words for ${change.end} ${change.axis} from ${q(change.from)} to ${q(change.to)}.`;
    case "task-added":
      return `Added ${q(change.text)} in ${ZONES[zoneOf(change)]} (impact ${change.impact}, urgency ${change.urgency}${change.group ? `, group ${q(groupLabel(change.group))}` : ""}).`;
    case "task-removed":
      return `Removed ${q(change.text)}.`;
    case "task-edited":
      return `Changed the task ${q(change.from)} to ${q(change.to)}.`;
    case "task-moved": {
      const [from, to] = [zoneOf(change.from), zoneOf(change.to)];
      const parts = (["impact", "urgency"] as const).filter((k) => change.from[k] !== change.to[k]).map((k) => `${k} ${change.from[k]} to ${change.to[k]}`);
      return `Moved ${q(change.text)} ${from === to ? `within ${ZONES[to]}` : `from ${ZONES[from]} to ${ZONES[to]}`} (${parts.join(", ")}).`;
    }
    case "effort-changed":
      return `Changed the effort of ${q(change.text)} to ${EFFORT_WORDS[change.to]} (it was ${EFFORT_WORDS[change.from]}).`;
    case "group-changed":
      return change.to
        ? `Changed the group of ${q(change.text)} to ${q(groupLabel(change.to))} (it was ${change.from ? q(groupLabel(change.from)) : "in none"}).`
        : `Took ${q(change.text)} out of the group ${q(groupLabel(change.from!))}.`;
    case "stop-moved":
      return `Moved the stop line: it now comes after ${count(change.to)} (it was ${change.from}).`;
    case "stop-reworded":
      return `Changed the words on the stop line from ${q(change.from)} to ${q(change.to)}.`;
    case "stop-added":
      return `Added a stop line after ${count(change.after)}.`;
    case "stop-removed":
      return "Removed the stop line.";
    case "note-added":
      return `Added the note ${q(change.text)}${change.near ? ` next to ${q(taskText(change.near))}` : ""}.`;
    case "note-removed":
      return `Removed the note ${q(change.text)}.`;
    case "note-moved":
      return `Moved the note ${q(change.text)} ${change.to ? `next to ${q(taskText(change.to))}` : "away from any task"}.`;
  }
}
