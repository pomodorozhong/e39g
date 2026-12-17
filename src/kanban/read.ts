import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { CARD_FILLS, elementIds, LAYOUT, type E39gData } from "./draft.js";
import { BoardFileError, CARD_COLORS, type CardColor, type KanbanBoard, type KanbanCard, type KanbanLink, type KanbanNote } from "./schema.js";


export type Change =
  | { type: "title-changed"; from: string; to: string }
  | { type: "column-added"; column: string; label: string }
  | { type: "column-removed"; column: string; label: string }
  | { type: "column-renamed"; column: string; from: string; to: string }
  | { type: "columns-reordered"; order: string[] }
  | { type: "lane-renamed"; lane: string; from: string; to: string }
  | { type: "card-added"; card: string; text: string; column: string; lane?: string }
  | { type: "card-removed"; card: string; text: string }
  | { type: "card-moved"; card: string; text: string; from: { column: string; lane?: string }; to: { column: string; lane?: string } }
  | { type: "card-edited"; card: string; from: string; to: string }
  | { type: "card-recolored"; card: string; text: string; from: CardColor; to: CardColor }
  | { type: "cards-reordered"; column: string; lane?: string; order: string[] }
  | { type: "link-added"; from: string; to: string; label?: string }
  | { type: "link-removed"; from: string; to: string; label?: string }
  | { type: "link-relabeled"; from: string; to: string; was?: string; now?: string }
  | { type: "note-added"; text: string; near?: string }
  | { type: "note-removed"; text: string; near?: string }
  | { type: "note-moved"; text: string; from?: string; to?: string };

export interface ReadResult {
  board: KanbanBoard;
  /** What changed since `previous`; null when there was no previous board file. */
  changes: Change[] | null;
  /** Things on the drawing that e39g could not read with certainty. */
  warnings: string[];
}

const SHAPES = new Set(["rectangle", "ellipse", "diamond"]);

/** The card colour nearest a shape's fill. No fill counts as the default, grey. */
function colorOf(shape: ExElement): CardColor {
  const fill = String(shape.backgroundColor ?? "transparent").toLowerCase();
  const rgb = (hex: string) => {
    const m = /^#([0-9a-f]{6})$/.exec(hex) ?? /^#([0-9a-f]{3})$/.exec(hex);
    if (!m) return null;
    const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const target = rgb(fill);
  if (!target) return "grey";
  let best: CardColor = "grey";
  let bestDistance = Infinity;
  for (const name of CARD_COLORS) {
    const [r, g, b] = rgb(CARD_FILLS[name])!;
    const d = (r - target[0]) ** 2 + (g - target[1]) ** 2 + (b - target[2]) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = name;
    }
  }
  return best;
}
const FRAMES = new Set(["frame", "magicframe"]);

function e39g(el: ExElement): E39gData | undefined {
  const data = el.customData?.e39g;
  return data && typeof data === "object" && "kind" in data ? (data as E39gData) : undefined;
}

const center = (el: ExElement) => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });

function slug(text: string, fallback: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return s || fallback;
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/** Gap between two boxes, 0 if they overlap. */
function boxDistance(a: ExElement, b: ExElement): number {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.hypot(dx, dy);
}

const textOf = (el: ExElement) => (el.originalText ?? el.text ?? "").trim();

/**
 * Read a kanban drawing back into a board file. With `previous` (the board
 * file the drawing was drafted from, or last read into), also list what
 * changed and keep labels the drawing doesn't carry.
 */
export function readKanban(sceneValue: unknown, previous?: KanbanBoard): ReadResult {
  const scene = sceneValue as Partial<ExScene>;
  if (!scene || scene.type !== "excalidraw" || !Array.isArray(scene.elements))
    throw new BoardFileError("This is not an Excalidraw file: it has no \"type\": \"excalidraw\" and \"elements\" list.");

  const warnings: string[] = [];
  const elements = scene.elements.filter((e) => e && !e.isDeleted);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const used = new Set<ExElement>();

  // Title
  const titleEl = elements.find((e) => e39g(e)?.kind === "title");
  if (titleEl) used.add(titleEl);
  const title = (titleEl && textOf(titleEl)) || previous?.title || "Untitled board";

  // Columns: every frame, left to right.
  const frames = elements.filter((e) => FRAMES.has(e.type)).sort((a, b) => a.x - b.x);
  if (frames.length === 0) throw new BoardFileError("This drawing has no frames, so it has no kanban columns to read.");
  const prevColumn = new Map(previous?.columns.map((c) => [c.id, c]));
  const columnIds = new Set<string>();
  const columnOf = new Map<string, string>(); // frame element id -> column id
  const columns = frames.map((f, i) => {
    used.add(f);
    const tagged = e39g(f);
    let id: string;
    if (tagged?.kind === "column" && !columnIds.has(tagged.id) && (f.id === elementIds.column(tagged.id) || !frames.some((o) => o.id === elementIds.column(tagged.id)))) {
      id = tagged.id;
      columnIds.add(id);
    } else id = uniqueId(slug(f.name ?? "", `column-${i + 1}`), columnIds);
    columnOf.set(f.id, id);
    const label = (f.name ?? "").trim() || prevColumn.get(id)?.label || id;
    return { id, label };
  });

  // Lanes: e39g's locked bands, top to bottom.
  const bands = elements.filter((e) => e39g(e)?.kind === "lane").sort((a, b) => a.y - b.y);
  const prevLane = new Map(previous?.lanes?.map((l) => [l.id, l]));
  const laneIds = new Set<string>();
  const lanes = bands.flatMap((band) => {
    used.add(band);
    const id = (e39g(band) as { id: string }).id;
    if (laneIds.has(id)) return [];
    laneIds.add(id);
    const labelEl = elements.find((e) => {
      const t = e39g(e);
      return t?.kind === "lane-label" && t.lane === id;
    });
    if (labelEl) used.add(labelEl);
    const label = (labelEl && textOf(labelEl)) || prevLane.get(id)?.label || id;
    return [{ id, label, band }];
  });
  for (const e of elements) if (e39g(e)?.kind === "lane-label" || e39g(e)?.kind === "lane-divider") used.add(e);

  // Cards: shapes with words in them, plus e39g's own cards.
  const boundTextOf = (shape: ExElement) => {
    for (const ref of shape.boundElements ?? []) {
      if (ref.type !== "text") continue;
      const t = byId.get(ref.id);
      if (t && t.containerId === shape.id) return t;
    }
    return elements.find((t) => t.type === "text" && t.containerId === shape.id);
  };
  const shapes = elements.filter((e) => SHAPES.has(e.type) && e39g(e)?.kind !== "lane");
  const cardIds = new Set<string>();
  const cardOf = new Map<string, string>(); // shape element id -> card id
  const canonical = new Set(
    shapes.flatMap((s) => {
      const t = e39g(s);
      return t?.kind === "card" && s.id === elementIds.card(t.id) ? [s.id] : [];
    }),
  );
  const taggedIdsWithCanonical = new Set(
    shapes.flatMap((s) => {
      const t = e39g(s);
      return t?.kind === "card" && canonical.has(s.id) ? [t.id] : [];
    }),
  );
  interface RawCard {
    card: KanbanCard;
    el: ExElement;
    columnIndex: number;
    laneIndex: number;
  }
  const raw: RawCard[] = [];
  let ignoredShapes = 0;
  for (const shape of shapes) {
    const tagged = e39g(shape);
    const label = boundTextOf(shape);
    if (!label && tagged?.kind !== "card") {
      ignoredShapes++;
      continue;
    }
    used.add(shape);
    if (label) used.add(label);
    let words = label ? textOf(label) : "";
    let id: string;
    let data: Record<string, unknown> | undefined;
    const keepsId =
      tagged?.kind === "card" &&
      !cardIds.has(tagged.id) &&
      (canonical.has(shape.id) || !taggedIdsWithCanonical.has(tagged.id));
    if (keepsId && tagged?.kind === "card") {
      id = tagged.id;
      cardIds.add(id);
      data = tagged.data;
    } else {
      id = ""; // named after every kept id is known, below
    }
    if (!words) {
      const before = previous?.cards.find((c) => c.id === id)?.text;
      words = before ?? "(no text)";
      warnings.push(`Card "${id || "new"}" has no text${before ? ", so its old text was kept" : ""}.`);
    }

    // Column: the frame Excalidraw says it's in, else the one under its centre, else the nearest.
    const c = center(shape);
    let frameEl = shape.frameId ? frames.find((f) => f.id === shape.frameId) : undefined;
    frameEl ??= frames.find((f) => c.x >= f.x && c.x <= f.x + f.width && c.y >= f.y && c.y <= f.y + f.height);
    if (!frameEl) {
      frameEl = [...frames].sort((a, b) => Math.abs(center(a).x - c.x) - Math.abs(center(b).x - c.x))[0];
      warnings.push(`"${words}" is outside every column, so it was put in the nearest one, "${frameEl.name ?? columnOf.get(frameEl.id)}".`);
    }
    const columnIndex = frames.indexOf(frameEl);

    let laneIndex = 0;
    if (lanes.length) {
      laneIndex = lanes.findIndex((l) => c.y >= l.band.y && c.y <= l.band.y + l.band.height);
      if (laneIndex < 0) {
        laneIndex = lanes
          .map((l, i) => ({ i, d: Math.abs(center(l.band).y - c.y) }))
          .sort((a, b) => a.d - b.d)[0].i;
        warnings.push(`"${words}" is outside every lane, so it was put in the nearest one, "${lanes[laneIndex].label}".`);
      }
    }

    const card: KanbanCard = { id, column: columns[columnIndex].id, text: words };
    if (lanes.length) card.lane = lanes[laneIndex].id;
    const color = colorOf(shape);
    if (color !== "grey") card.color = color;
    if (data) card.data = data;
    raw.push({ card, el: shape, columnIndex, laneIndex });
  }
  for (const r of raw) {
    if (!r.card.id) r.card.id = uniqueId(slug(r.card.text, "card"), cardIds);
    cardOf.set(r.el.id, r.card.id);
  }
  raw.sort(
    (a, b) =>
      a.columnIndex - b.columnIndex || a.laneIndex - b.laneIndex || center(a.el).y - center(b.el).y || center(a.el).x - center(b.el).x,
  );
  const cards = raw.map((r) => r.card);

  // Links: arrows attached to a card at both ends.
  const links: KanbanLink[] = [];
  const linkKeys = new Set<string>();
  let looseArrows = 0;
  for (const a of elements.filter((e) => e.type === "arrow")) {
    used.add(a);
    const from = a.startBinding ? cardOf.get(a.startBinding.elementId) : undefined;
    const to = a.endBinding ? cardOf.get(a.endBinding.elementId) : undefined;
    const labelEl = elements.find((t) => t.type === "text" && t.containerId === a.id);
    if (labelEl) used.add(labelEl);
    if (!from || !to || from === to) {
      looseArrows++;
      continue;
    }
    const key = `${from}\u0000${to}`;
    if (linkKeys.has(key)) continue;
    linkKeys.add(key);
    const label = labelEl ? textOf(labelEl) : "";
    links.push(label ? { from, to, label } : { from, to });
  }
  if (looseArrows)
    warnings.push(
      `${looseArrows} arrow${looseArrows > 1 ? "s aren't" : " isn't"} attached to a card at both ends, so ${looseArrows > 1 ? "they were" : "it was"} left out. Drag an arrow's ends onto cards until they snap to attach it.`,
    );

  // Notes: every other piece of text, matched to the nearest card.
  const cardEls = raw.map((r) => r.el);
  const noteEls = elements
    .filter((e) => e.type === "text" && !used.has(e) && !(e.containerId && byId.has(e.containerId)) && textOf(e))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const notes: KanbanNote[] = noteEls.map((n) => {
    used.add(n);
    let near: string | undefined;
    let best: number = LAYOUT.noteDistance;
    // A note e39g drew stays with its card while it's still close enough to count as a note on it,
    // even if another card is nearer: the room left for an arrow can put the next card closer.
    const tagged = e39g(n);
    const ownId = tagged?.kind === "note" ? tagged.near : undefined;
    const own = ownId ? cardEls.find((el) => cardOf.get(el.id) === ownId) : undefined;
    if (ownId && own && boxDistance(n, own) <= LAYOUT.noteDistance) return { text: textOf(n), near: ownId };
    for (const el of cardEls) {
      const d = boxDistance(n, el);
      if (d <= best) {
        best = d;
        near = cardOf.get(el.id);
      }
    }
    return near ? { text: textOf(n), near } : { text: textOf(n) };
  });

  const ignored = elements.filter((e) => !used.has(e) && !(e.type === "text" && e.containerId)).length;
  if (ignored || ignoredShapes) {
    const n = ignored;
    warnings.push(`${n} drawing element${n > 1 ? "s" : ""} (shapes without text, lines, sketches or images) ${n > 1 ? "were" : "was"} ignored.`);
  }

  // The font is a board setting, not an edit: keep the board file's, or the one the draft recorded.
  const titleData = titleEl && e39g(titleEl);
  const font = previous?.font ?? (titleData?.kind === "title" ? titleData.font : undefined);
  const board: KanbanBoard = { template: "kanban", title, ...(font ? { font } : {}), columns, cards };
  if (lanes.length) board.lanes = lanes.map(({ id, label }) => ({ id, label }));
  if (links.length) board.links = links;
  if (notes.length) board.notes = notes;

  return { board, changes: previous ? diffKanban(previous, board) : null, warnings };
}

/** List what changed between two board files, in the order a person would read it. */
export function diffKanban(before: KanbanBoard, after: KanbanBoard): Change[] {
  const changes: Change[] = [];
  if (before.title !== after.title) changes.push({ type: "title-changed", from: before.title, to: after.title });

  const beforeCols = new Map(before.columns.map((c) => [c.id, c]));
  const afterCols = new Map(after.columns.map((c) => [c.id, c]));
  for (const c of after.columns) {
    const b = beforeCols.get(c.id);
    if (!b) changes.push({ type: "column-added", column: c.id, label: c.label });
    else if (b.label !== c.label) changes.push({ type: "column-renamed", column: c.id, from: b.label, to: c.label });
  }
  for (const c of before.columns)
    if (!afterCols.has(c.id)) changes.push({ type: "column-removed", column: c.id, label: c.label });
  const commonCols = (list: { id: string }[], other: Map<string, unknown>) => list.map((c) => c.id).filter((id) => other.has(id));
  const colsBefore = commonCols(before.columns, afterCols);
  const colsAfter = commonCols(after.columns, beforeCols);
  if (colsBefore.join() !== colsAfter.join()) changes.push({ type: "columns-reordered", order: after.columns.map((c) => c.id) });

  const beforeLanes = new Map(before.lanes?.map((l) => [l.id, l]));
  for (const l of after.lanes ?? []) {
    const b = beforeLanes.get(l.id);
    if (b && b.label !== l.label) changes.push({ type: "lane-renamed", lane: l.id, from: b.label, to: l.label });
  }

  const beforeCards = new Map(before.cards.map((c) => [c.id, c]));
  const afterCards = new Map(after.cards.map((c) => [c.id, c]));
  const where = (c: KanbanCard) => (c.lane !== undefined ? { column: c.column, lane: c.lane } : { column: c.column });
  for (const c of after.cards) {
    const b = beforeCards.get(c.id);
    if (!b) {
      changes.push({ type: "card-added", card: c.id, text: c.text, ...where(c) });
      continue;
    }
    if (b.column !== c.column || b.lane !== c.lane) changes.push({ type: "card-moved", card: c.id, text: c.text, from: where(b), to: where(c) });
    if (b.text !== c.text) changes.push({ type: "card-edited", card: c.id, from: b.text, to: c.text });
    if ((b.color ?? "grey") !== (c.color ?? "grey"))
      changes.push({ type: "card-recolored", card: c.id, text: c.text, from: b.color ?? "grey", to: c.color ?? "grey" });
  }
  for (const c of before.cards) if (!afterCards.has(c.id)) changes.push({ type: "card-removed", card: c.id, text: c.text });

  // Order within each column and lane, among cards that were there before and still are.
  const cell = (c: KanbanCard) => `${c.column}\u0000${c.lane ?? ""}`;
  const cells = new Map<string, { column: string; lane?: string; before: string[]; after: string[] }>();
  const stayed = (c: KanbanCard) => {
    const b = beforeCards.get(c.id);
    const a = afterCards.get(c.id);
    return b && a && cell(a) === cell(b);
  };
  for (const c of before.cards.filter(stayed)) {
    const k = cell(c);
    if (!cells.has(k)) cells.set(k, { column: c.column, ...(c.lane !== undefined ? { lane: c.lane } : {}), before: [], after: [] });
    cells.get(k)!.before.push(c.id);
  }
  for (const c of after.cards.filter(stayed)) cells.get(cell(c))!.after.push(c.id);
  for (const [k, v] of cells) {
    if (v.before.join() === v.after.join()) continue;
    const order = after.cards.filter((c) => cell(c) === k).map((c) => c.id);
    changes.push({ type: "cards-reordered", column: v.column, ...(v.lane !== undefined ? { lane: v.lane } : {}), order });
  }

  const linkKey = (l: KanbanLink) => `${l.from}\u0000${l.to}`;
  const beforeLinks = new Map((before.links ?? []).map((l) => [linkKey(l), l]));
  const afterLinks = new Map((after.links ?? []).map((l) => [linkKey(l), l]));
  for (const [k, l] of afterLinks) {
    const b = beforeLinks.get(k);
    if (!b) changes.push({ type: "link-added", from: l.from, to: l.to, ...(l.label ? { label: l.label } : {}) });
    else if ((b.label ?? "") !== (l.label ?? ""))
      changes.push({ type: "link-relabeled", from: l.from, to: l.to, ...(b.label ? { was: b.label } : {}), ...(l.label ? { now: l.label } : {}) });
  }
  for (const [k, l] of beforeLinks)
    if (!afterLinks.has(k)) changes.push({ type: "link-removed", from: l.from, to: l.to, ...(l.label ? { label: l.label } : {}) });

  // Notes are matched by their words; the same words near another card is a move.
  const remaining = [...(before.notes ?? [])];
  const added: KanbanNote[] = [];
  for (const n of after.notes ?? []) {
    const exact = remaining.findIndex((b) => b.text === n.text && b.near === n.near);
    if (exact >= 0) {
      remaining.splice(exact, 1);
      continue;
    }
    added.push(n);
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

/** One plain-English line per change, naming cards by their words. */
export function describeChange(change: Change, board: KanbanBoard, before?: KanbanBoard): string {
  const cardText = (id: string) => board.cards.find((c) => c.id === id)?.text ?? before?.cards.find((c) => c.id === id)?.text ?? id;
  const columnLabel = (id: string) => board.columns.find((c) => c.id === id)?.label ?? before?.columns.find((c) => c.id === id)?.label ?? id;
  const laneLabel = (id: string) => board.lanes?.find((l) => l.id === id)?.label ?? before?.lanes?.find((l) => l.id === id)?.label ?? id;
  const place = (p: { column: string; lane?: string }) => (p.lane !== undefined ? `${columnLabel(p.column)} / ${laneLabel(p.lane)}` : columnLabel(p.column));
  const q = (s: string) => `"${s}"`;
  switch (change.type) {
    case "title-changed":
      return `Renamed the board from ${q(change.from)} to ${q(change.to)}.`;
    case "column-added":
      return `Added the column ${q(change.label)}.`;
    case "column-removed":
      return `Removed the column ${q(change.label)}.`;
    case "column-renamed":
      return `Renamed the column ${q(change.from)} to ${q(change.to)}.`;
    case "columns-reordered":
      return `Reordered the columns: ${change.order.map((id) => q(columnLabel(id))).join(", ")}.`;
    case "lane-renamed":
      return `Renamed the lane ${q(change.from)} to ${q(change.to)}.`;
    case "card-added":
      return `Added ${q(change.text)} in ${place(change)}.`;
    case "card-removed":
      return `Removed ${q(change.text)}.`;
    case "card-moved":
      return `Moved ${q(change.text)} from ${place(change.from)} to ${place(change.to)}.`;
    case "card-edited":
      return `Changed the card ${q(change.from)} to ${q(change.to)}.`;
    case "card-recolored":
      return `Made ${q(change.text)} ${change.to} (it was ${change.from}).`;
    case "cards-reordered":
      return `Reordered ${place(change)}: ${change.order.map((id) => q(cardText(id))).join(", ")}.`;
    case "link-added":
      return `Added an arrow from ${q(cardText(change.from))} to ${q(cardText(change.to))}${change.label ? ` saying ${q(change.label)}` : ""}.`;
    case "link-removed":
      return `Removed the arrow from ${q(cardText(change.from))} to ${q(cardText(change.to))}.`;
    case "link-relabeled":
      return `Changed the arrow from ${q(cardText(change.from))} to ${q(cardText(change.to))} to say ${change.now ? q(change.now) : "nothing"}.`;
    case "note-added":
      return `Added the note ${q(change.text)}${change.near ? ` next to ${q(cardText(change.near))}` : ""}.`;
    case "note-removed":
      return `Removed the note ${q(change.text)}.`;
    case "note-moved":
      return `Moved the note ${q(change.text)} ${change.to ? `next to ${q(cardText(change.to))}` : "away from any card"}.`;
  }
}
