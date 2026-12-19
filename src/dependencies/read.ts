import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { addedId } from "../kanban/ids.js";
import { cardColorOf } from "../kanban/palette.js";
import { columnOf, elementIds, fieldName, FILLS, LAYOUT, SPLIT_EXEMPT, type DependenciesE39gData, type DrawnTask } from "./draft.js";
import { findLoop, Graph } from "./graph.js";
import { BoardFileError, MAX_TAG_LENGTH, type DependenciesBoard, type DependenciesNote, type DependenciesTask, type TaskStatus } from "./schema.js";

export type Change =
  | { type: "title-changed"; from: string; to: string }
  | { type: "task-added"; task: string; text: string; field?: string; group?: string }
  | { type: "task-removed"; task: string; text: string }
  | { type: "task-edited"; task: string; from: string; to: string }
  | { type: "task-regrouped"; task: string; text: string; field: string; from?: string; to?: string }
  | { type: "status-changed"; task: string; text: string; from?: TaskStatus; to?: TaskStatus }
  | { type: "tag-changed"; task: string; text: string; from?: string; to?: string }
  | { type: "blocks-added"; from: string; to: string }
  | { type: "blocks-removed"; from: string; to: string }
  | { type: "note-added"; text: string; near?: string }
  | { type: "note-removed"; text: string; near?: string }
  | { type: "note-moved"; text: string; from?: string; to?: string };

export interface ReadResult {
  board: DependenciesBoard;
  /** What changed since `previous`; null when there was no previous board file. */
  changes: Change[] | null;
  /** Things on the drawing that e39g could not read with certainty, or that mean nothing. */
  warnings: string[];
  /** What the changes mean for the plan: what can start now, what became blocked, split groups. */
  meaning: string[];
  /** When the arrows now form a loop: the tasks in it, in order. The board file must not be written then. */
  loop: string[] | null;
}

const SHAPES = new Set(["rectangle", "ellipse", "diamond"]);
/** Elements e39g draws that are never tasks, even though some are shapes. */
const NOT_TASKS = new Set(["legend", "lane", "task-dot", "title", "column", "lane-label", "lane-divider", "task-tag", "note", "blocks"]);

function e39g(el: ExElement): DependenciesE39gData | undefined {
  const data = el.customData?.e39g;
  return data && typeof data === "object" && "kind" in data ? (data as DependenciesE39gData) : undefined;
}

const center = (el: ExElement) => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });
const textOf = (el: ExElement) => (el.originalText ?? el.text ?? "").trim();

/** Gap between two boxes, 0 if they overlap. */
function boxDistance(a: ExElement, b: ExElement): number {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(dx, dy);
}

/** A grey fill means done. No fill, or one that isn't a colour, doesn't: a box drawn see-through is still a task to do. */
const isGreyFill = (fill: unknown) => /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(fill ?? "")) && cardColorOf(String(fill).toLowerCase()) === "grey";
const colorName = (fill: unknown) => (isGreyFill(fill) ? "grey" : cardColorOf(String(fill ?? "").toLowerCase()));
/** How far outside a card the centre of an in-progress dot may be and still count as on it. */
const DOT_REACH = 14;

/**
 * Read a dependencies drawing back into a board file. With `previous` (the
 * board file the drawing was drafted from, or last read into), also list what
 * changed, and keep what the drawing doesn't show: arrows it left off, group
 * fields that aren't the bands, and each task's data.
 */
export function readDependencies(sceneValue: unknown, previous?: DependenciesBoard): ReadResult {
  const scene = sceneValue as Partial<ExScene>;
  if (!scene || scene.type !== "excalidraw" || !Array.isArray(scene.elements))
    throw new BoardFileError('This is not an Excalidraw file: it has no "type": "excalidraw" and "elements" list.');

  const warnings: string[] = [];
  const elements = scene.elements.filter((e) => e && !e.isDeleted);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const used = new Set<ExElement>();
  for (const e of elements) {
    const kind = e39g(e)?.kind;
    if (kind && ["legend", "column", "lane-label", "lane-divider", "task-dot"].includes(kind)) used.add(e);
  }

  // Title, and which group field the bands were drawn from.
  const titleEl = elements.find((e) => e39g(e)?.kind === "title");
  if (titleEl) used.add(titleEl);
  const titleData = titleEl && e39g(titleEl);
  const title = (titleEl && textOf(titleEl)) || previous?.title || "Untitled plan";
  const drawnField = titleData?.kind === "title" ? titleData.lanes : undefined;
  const font = previous?.font ?? (titleData?.kind === "title" ? titleData.font : undefined);

  // Bands, top to bottom.
  const bands = elements
    .filter((e) => e39g(e)?.kind === "lane")
    .sort((a, b) => a.y - b.y)
    .map((el) => {
      used.add(el);
      const d = e39g(el) as { field: string; id: string | null };
      return { el, field: d.field, id: d.id };
    });
  const field = bands[0]?.field ?? drawnField;
  const bandAt = (el: ExElement, words: string) => {
    if (!bands.length) return undefined;
    const c = center(el);
    let band = bands.find((b) => c.y >= b.el.y && c.y <= b.el.y + b.el.height);
    if (!band) {
      band = [...bands].sort((a, b) => Math.abs(center(a.el).y - c.y) - Math.abs(center(b.el).y - c.y))[0];
      warnings.push(`"${words}" is outside every band, so it was put in the nearest one.`);
    }
    return band;
  };

  // Columns, from their labels, to notice cards dragged left or right.
  const columnLabels = elements
    .filter((e) => e39g(e)?.kind === "column")
    .map((e) => ({ x: e.x, column: (e39g(e) as { wait: number }).wait + 1 }))
    .sort((a, b) => a.x - b.x);
  const columnAt = (el: ExElement) => {
    if (!columnLabels.length) return undefined;
    const x = el.x;
    return [...columnLabels].sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0].column;
  };

  // Tasks: shapes with words in them, plus e39g's own task cards.
  const boundTextOf = (shape: ExElement) => {
    for (const ref of shape.boundElements ?? []) {
      if (ref.type !== "text") continue;
      const t = byId.get(ref.id);
      if (t && t.containerId === shape.id) return t;
    }
    return elements.find((t) => t.type === "text" && t.containerId === shape.id);
  };
  const shapes = elements.filter((e) => SHAPES.has(e.type) && !NOT_TASKS.has(e39g(e)?.kind ?? ""));
  const canonical = new Set(
    shapes.flatMap((s) => {
      const t = e39g(s);
      return t?.kind === "task" && s.id === elementIds.task(t.id) ? [s.id] : [];
    }),
  );
  const taggedWithCanonical = new Set(
    shapes.flatMap((s) => {
      const t = e39g(s);
      return t?.kind === "task" && canonical.has(s.id) ? [t.id] : [];
    }),
  );
  const prevTasks = new Map(previous?.tasks.map((t) => [t.id, t]));
  const prevGraph = previous ? new Graph(previous.tasks) : undefined;
  const taskIds = new Set<string>();
  const taskOf = new Map<string, string>(); // shape element id -> task id
  interface Raw {
    task: DependenciesTask;
    el: ExElement;
    tagged?: { groups?: Record<string, string>; data?: Record<string, unknown> };
    band?: { field: string; id: string | null };
  }
  const raw: Raw[] = [];
  let ignoredShapes = 0;
  for (const shape of shapes) {
    const tagged = e39g(shape);
    const label = boundTextOf(shape);
    if (!label && tagged?.kind !== "task") {
      ignoredShapes++;
      continue;
    }
    used.add(shape);
    if (label) used.add(label);
    let id = "";
    if (tagged?.kind === "task" && !taskIds.has(tagged.id) && (canonical.has(shape.id) || !taggedWithCanonical.has(tagged.id))) {
      id = tagged.id;
      taskIds.add(id);
    }
    let words = label ? textOf(label) : "";
    if (!words) {
      const before = prevTasks.get(id)?.text;
      words = before ?? "(no text)";
      warnings.push(`Task "${id || "new"}" has no text${before ? ", so its old text was kept" : ""}.`);
    }
    raw.push({
      task: { id, text: words },
      el: shape,
      ...(tagged?.kind === "task" ? { tagged: { groups: tagged.groups, data: tagged.data } } : {}),
      band: bandAt(shape, words),
    });
  }
  // How the draft drew each task, kept on its card: the board file may have been rewritten by an
  // earlier read since, without the drawing being drawn again.
  const drawnAs = new Map<string, DrawnTask>();
  for (const r of raw) {
    if (!r.task.id) r.task.id = addedId(r.task.text, "task", r.el.id, prevTasks.keys(), taskIds);
    taskOf.set(r.el.id, r.task.id);
    const tagged = e39g(r.el);
    if (canonical.has(r.el.id) && tagged?.kind === "task" && tagged.drawn) drawnAs.set(r.task.id, tagged.drawn);
  }

  // Groups, status, tag and data for each task.
  // A task is in progress when an in-progress dot sits on its card, wherever the dot came from: a
  // dot copied onto another card marks that one. A dot on two cards (one dragged over another)
  // belongs to the card whose top-right corner is nearest.
  const dotted = new Set<ExElement>();
  for (const e of elements) {
    if (e39g(e)?.kind !== "task-dot") continue;
    const d = center(e);
    const on = raw
      .map((r) => r.el)
      .filter((el) => d.x >= el.x - DOT_REACH && d.x <= el.x + el.width + DOT_REACH && d.y >= el.y - DOT_REACH && d.y <= el.y + el.height + DOT_REACH);
    const corner = (el: ExElement) => Math.hypot(d.x - (el.x + el.width), d.y - el.y);
    const nearest = on.sort((a, b) => corner(a) - corner(b))[0];
    if (nearest) dotted.add(nearest);
  }
  const tagEls = new Map<string, ExElement>();
  for (const e of elements) {
    const d = e39g(e);
    if (d?.kind === "task-tag" && e.type === "text") {
      used.add(e);
      if (!tagEls.has(d.task)) tagEls.set(d.task, e);
    }
  }
  const sideways: string[] = [];
  const longTags: DependenciesNote[] = [];
  const mismatched: { text: string; color: string }[] = [];
  for (const r of raw) {
    const before = prevTasks.get(r.task.id);
    const groups = { ...(before?.groups ?? r.tagged?.groups ?? {}) };
    if (field !== undefined && r.band) {
      if (r.band.id === null) delete groups[field];
      else groups[field] = r.band.id;
    }
    if (Object.keys(groups).length) r.task.groups = groups;

    let status: TaskStatus | undefined;
    if (isGreyFill(r.el.backgroundColor)) status = "done";
    else if (dotted.has(r.el)) status = "doing";
    if (status) r.task.status = status;

    const tagEl = tagEls.get(r.task.id);
    const tagWords = tagEl ? textOf(tagEl) : "";
    if (tagWords.length > MAX_TAG_LENGTH) {
      // Too long for a tag: keep the words as a note on the task, so the rest of the edits can still be read.
      longTags.push({ text: tagWords, near: r.task.id });
      warnings.push(`The words above "${r.task.text}" are longer than a tag's ${MAX_TAG_LENGTH} characters, so they were kept as a note on that task instead. Shorten them to make them its tag.`);
    } else if (tagWords) r.task.tag = before?.tag && before.tag.toUpperCase() === tagWords.toUpperCase() ? before.tag : tagWords;

    const data = before ? before.data : r.tagged?.data;
    if (data && Object.keys(data).length) r.task.data = data;

    const drawnAt = drawnAs.get(r.task.id)?.column ?? (before && prevGraph ? columnOf(prevGraph, r.task.id) : undefined);
    const now = columnAt(r.el);
    if (drawnAt !== undefined && now !== undefined && now !== drawnAt) sideways.push(r.task.text);
  }

  // Arrows: those attached to a task at both ends. Arrows the draft left off (from done
  // tasks, or implied by others) stay; an arrow the draft drew and the person deleted goes.
  const present = new Map<string, { from: string; to: string }>();
  let looseArrows = 0;
  for (const a of elements.filter((e) => e.type === "arrow")) {
    used.add(a);
    const from = a.startBinding ? taskOf.get(a.startBinding.elementId) : undefined;
    const to = a.endBinding ? taskOf.get(a.endBinding.elementId) : undefined;
    for (const t of elements) if (t.type === "text" && t.containerId === a.id) used.add(t);
    if (!from || !to || from === to) {
      looseArrows++;
      continue;
    }
    present.set(`${from}\u0000${to}`, { from, to });
  }
  if (looseArrows)
    warnings.push(
      `${looseArrows} arrow${looseArrows > 1 ? "s aren't" : " isn't"} attached to a task at both ends, so ${looseArrows > 1 ? "they were" : "it was"} left out. Drag an arrow's ends onto cards until they snap to attach it.`,
    );
  const wasDrawn = new Set<string>();
  for (const e of prevGraph?.drawnEdges() ?? []) if (!drawnAs.has(e.from)) wasDrawn.add(`${e.from}\u0000${e.to}`);
  for (const [from, d] of drawnAs) for (const to of d.blocks ?? []) wasDrawn.add(`${from}\u0000${to}`);
  const blocks = new Map<string, string[]>();
  for (const t of previous?.tasks ?? [])
    for (const to of t.blocks ?? []) {
      const key = `${t.id}\u0000${to}`;
      if (taskIds.has(t.id) && taskIds.has(to) && (present.has(key) || !wasDrawn.has(key))) blocks.set(t.id, [...(blocks.get(t.id) ?? []), to]);
    }
  for (const { from, to } of present.values()) if (!(blocks.get(from) ?? []).includes(to)) blocks.set(from, [...(blocks.get(from) ?? []), to]);

  // Keep the board file's task order; new tasks go after, top to bottom and left to right.
  const prevOrder = new Map(previous?.tasks.map((t, i) => [t.id, i]));
  raw.sort((a, b) => {
    const pa = prevOrder.get(a.task.id);
    const pb = prevOrder.get(b.task.id);
    if (pa !== undefined || pb !== undefined) return (pa ?? Infinity) - (pb ?? Infinity);
    return a.el.x - b.el.x || a.el.y - b.el.y;
  });
  const tasks: DependenciesTask[] = raw.map((r) => {
    const t: DependenciesTask = { id: r.task.id, text: r.task.text };
    if (r.task.groups) t.groups = r.task.groups;
    if (r.task.status) t.status = r.task.status;
    const b = blocks.get(r.task.id);
    if (b?.length) t.blocks = b;
    if (r.task.tag) t.tag = r.task.tag;
    if (r.task.data) t.data = r.task.data;
    return t;
  });

  // Notes: every other piece of text, matched to the nearest card.
  const taskEls = raw.map((r) => r.el);
  const notes: DependenciesNote[] = elements
    .filter((e) => e.type === "text" && !used.has(e) && !(e.containerId && byId.has(e.containerId)) && textOf(e))
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((n) => {
      used.add(n);
      const tagged = e39g(n);
      const ownId = tagged?.kind === "note" ? tagged.near : undefined;
      const own = ownId ? taskEls.find((el) => taskOf.get(el.id) === ownId) : undefined;
      if (ownId && own && boxDistance(n, own) <= LAYOUT.noteDistance) return { text: textOf(n), near: ownId };
      let near: string | undefined;
      let best: number = LAYOUT.noteDistance;
      for (const el of taskEls) {
        const d = boxDistance(n, el);
        if (d <= best) {
          best = d;
          near = taskOf.get(el.id);
        }
      }
      return near ? { text: textOf(n), near } : { text: textOf(n) };
    });
  notes.push(...longTags);

  // Keep the board file's note order; new notes go after, top to bottom.
  const prevNotes = previous?.notes ?? [];
  const noteRank = (n: DependenciesNote) => {
    const exact = prevNotes.findIndex((p) => p.text === n.text && p.near === n.near);
    const sameWords = prevNotes.findIndex((p) => p.text === n.text);
    return exact >= 0 ? exact : sameWords >= 0 ? sameWords + 0.5 : Infinity;
  };
  notes.sort((a, b) => noteRank(a) - noteRank(b));

  const ignored = elements.filter((e) => !used.has(e) && !(e.type === "text" && e.containerId)).length;
  if (ignored || ignoredShapes)
    warnings.push(`${ignored} drawing element${ignored === 1 ? " was" : "s were"} ignored (shapes without text, lines, sketches or images).`);

  // Without a board file, the group values come from the drawing: band labels, and the groups kept on each card.
  function groupsFromDrawing(): NonNullable<DependenciesBoard["groups"]> {
    const out: NonNullable<DependenciesBoard["groups"]> = {};
    const add = (f: string, id: string, label: string) => {
      out[f] ??= [];
      if (!out[f].some((v) => v.id === id)) out[f].push({ id, label });
    };
    for (const b of bands) {
      if (b.id === null) continue;
      const labelEl = elements.find((e) => {
        const d = e39g(e);
        return d?.kind === "lane-label" && d.lane === b.id;
      });
      add(b.field, b.id, (labelEl && textOf(labelEl)) || b.id);
    }
    for (const t of tasks) for (const [f, id] of Object.entries(t.groups ?? {})) add(f, id, id);
    return out;
  }

  const board: DependenciesBoard = { template: "dependencies", title, ...(font ? { font } : {}), tasks };
  const groupFields = previous?.groups ?? groupsFromDrawing();
  if (Object.keys(groupFields).length) board.groups = groupFields;
  // The board file's own lanes field, even when this drawing was drawn by another with --lanes.
  const lanes = previous ? previous.lanes : field;
  if (lanes !== undefined) board.lanes = lanes;
  if (notes.length) board.notes = notes;

  const loop = findLoop(tasks);
  if (loop) {
    const text = new Map(tasks.map((t) => [t.id, t.text]));
    return { board, changes: previous ? diffDependencies(previous, board) : null, warnings, meaning: [], loop: loop.map((id) => text.get(id) ?? id) };
  }

  // Colours that disagree with the arrows aren't stored: red and green are worked out.
  const graph = new Graph(tasks);
  for (const r of raw) {
    const st = graph.readiness(r.task.id);
    const color = colorName(r.el.backgroundColor);
    // Only a colour the person changed counts. A card the draft drew red can be stale after other
    // edits unblock it; that is not a mismatch, and the next draft colours it again.
    const drawnReadiness = drawnAs.get(r.task.id)?.readiness ?? (prevGraph && prevTasks.has(r.task.id) ? prevGraph.readiness(r.task.id) : undefined);
    const drawn = drawnReadiness && colorName(FILLS[drawnReadiness]);
    if (color === drawn) continue;
    if (st === "go" && color === "red") mismatched.push({ text: r.task.text, color: "red, but nothing blocking it is left, so it can start" });
    if (st === "blocked" && color === "green") mismatched.push({ text: r.task.text, color: "green, but something blocking it isn't done, so it's blocked" });
  }
  for (const m of mismatched) warnings.push(`"${m.text}" is ${m.color}. Red and green come from the arrows, so the colour wasn't stored.`);
  const movedSideways = sideways.filter((t) => !mismatched.some((m) => m.text === t));
  if (movedSideways.length)
    warnings.push(
      `${movedSideways.map((t) => `"${t}"`).join(", ")} ${movedSideways.length > 1 ? "were" : "was"} dragged left or right. That doesn't change anything: columns come from the arrows. To change when a task can start, change its arrows.`,
    );

  return { board, changes: previous ? diffDependencies(previous, board) : null, warnings, meaning: meaningOf(previous, board), loop: null };
}

/** List what changed between two board files, in the order a person would read it. */
export function diffDependencies(before: DependenciesBoard, after: DependenciesBoard): Change[] {
  const changes: Change[] = [];
  if (before.title !== after.title) changes.push({ type: "title-changed", from: before.title, to: after.title });
  const field = after.lanes;
  const beforeTasks = new Map(before.tasks.map((t) => [t.id, t]));
  const afterTasks = new Map(after.tasks.map((t) => [t.id, t]));
  for (const t of after.tasks) {
    const b = beforeTasks.get(t.id);
    if (!b) {
      const group = field !== undefined ? t.groups?.[field] : undefined;
      changes.push({ type: "task-added", task: t.id, text: t.text, ...(field !== undefined && group !== undefined ? { field, group } : {}) });
      continue;
    }
    if (b.text !== t.text) changes.push({ type: "task-edited", task: t.id, from: b.text, to: t.text });
    const fields = new Set([...Object.keys(b.groups ?? {}), ...Object.keys(t.groups ?? {})]);
    for (const f of fields) {
      const from = b.groups?.[f];
      const to = t.groups?.[f];
      if (from !== to) changes.push({ type: "task-regrouped", task: t.id, text: t.text, field: f, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) });
    }
    if (b.status !== t.status) changes.push({ type: "status-changed", task: t.id, text: t.text, ...(b.status ? { from: b.status } : {}), ...(t.status ? { to: t.status } : {}) });
    if (b.tag !== t.tag) changes.push({ type: "tag-changed", task: t.id, text: t.text, ...(b.tag ? { from: b.tag } : {}), ...(t.tag ? { to: t.tag } : {}) });
  }
  for (const t of before.tasks) if (!afterTasks.has(t.id)) changes.push({ type: "task-removed", task: t.id, text: t.text });

  const edges = (board: DependenciesBoard) => new Set(board.tasks.flatMap((t) => (t.blocks ?? []).map((to) => `${t.id}\u0000${to}`)));
  const was = edges(before);
  const now = edges(after);
  for (const k of now)
    if (!was.has(k)) {
      const [from, to] = k.split("\u0000");
      changes.push({ type: "blocks-added", from, to });
    }
  for (const k of was) {
    const [from, to] = k.split("\u0000");
    if (!now.has(k) && afterTasks.has(from) && afterTasks.has(to)) changes.push({ type: "blocks-removed", from, to });
  }

  const remaining = [...(before.notes ?? [])];
  const added: DependenciesNote[] = [];
  for (const n of after.notes ?? []) {
    const exact = remaining.findIndex((b) => b.text === n.text && b.near === n.near);
    if (exact >= 0) remaining.splice(exact, 1);
    else added.push(n);
  }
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
function meaningOf(before: DependenciesBoard | undefined, after: DependenciesBoard): string[] {
  const graph = new Graph(after.tasks);
  const old = before ? new Graph(before.tasks) : undefined;
  const text = new Map(after.tasks.map((t) => [t.id, t.text]));
  const names = (ids: string[]) => ids.map((id) => `"${text.get(id)}"`).join(", ");
  const lines: string[] = [];
  const known = (id: string) => old?.ids.includes(id) ?? false;
  const nowStart = graph.canStart().filter((id) => !old || !known(id) || old.readiness(id) !== "go");
  const nowBlocked = after.tasks.map((t) => t.id).filter((id) => graph.readiness(id) === "blocked" && (!old || (known(id) && old.readiness(id) !== "blocked")));
  if (nowStart.length) lines.push(old ? `Can start now that couldn't before: ${names(nowStart)}.` : `Can start now: ${names(nowStart)}.`);
  if (old && nowBlocked.length) lines.push(`Now blocked: ${names(nowBlocked)}.`);
  for (const [f, values] of Object.entries(after.groups ?? {}).filter(([f]) => f !== SPLIT_EXEMPT))
    for (const s of graph.splits(f, values.map((v) => v.id))) {
      const label = values.find((v) => v.id === s.group)?.label ?? s.group;
      lines.push(`Split: ${label} waits on ${names(s.outside)} in the middle.`);
    }
  return lines;
}

/** One plain-English line per change, naming tasks by their words. */
export function describeChange(change: Change, board: DependenciesBoard, before?: DependenciesBoard): string {
  const taskText = (id: string) => board.tasks.find((t) => t.id === id)?.text ?? before?.tasks.find((t) => t.id === id)?.text ?? id;
  const groupLabel = (f: string, id?: string) =>
    id === undefined ? `no ${fieldName(f)}` : (board.groups?.[f]?.find((v) => v.id === id)?.label ?? before?.groups?.[f]?.find((v) => v.id === id)?.label ?? id);
  const statusName = (s?: TaskStatus) => (s === "done" ? "done" : s === "doing" ? "in progress" : "not started");
  const q = (s: string) => `"${s}"`;
  switch (change.type) {
    case "title-changed":
      return `Renamed the board from ${q(change.from)} to ${q(change.to)}.`;
    case "task-added":
      return `Added the task ${q(change.text)}${change.field && change.group ? ` for ${groupLabel(change.field, change.group)}` : ""}.`;
    case "task-removed":
      return `Removed the task ${q(change.text)}, with its arrows.`;
    case "task-edited":
      return `Changed the task ${q(change.from)} to ${q(change.to)}.`;
    case "task-regrouped":
      return `Moved ${q(change.text)} from ${groupLabel(change.field, change.from)} to ${groupLabel(change.field, change.to)}.`;
    case "status-changed":
      return `Marked ${q(change.text)} ${statusName(change.to)} (it was ${statusName(change.from)}).`;
    case "tag-changed":
      return change.to ? `Changed the tag on ${q(change.text)} to ${q(change.to)}${change.from ? ` (it was ${q(change.from)})` : ""}.` : `Removed the tag ${q(change.from ?? "")} from ${q(change.text)}.`;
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
