import {
  arrow,
  DEFAULT_FONT,
  FONT_SIZE,
  frame,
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
import type { CardColor, KanbanBoard, KanbanCard, KanbanLink } from "./schema.js";

export const LAYOUT = {
  columnWidth: 300,
  columnGap: 40,
  padding: 20,
  cardGap: 16,
  minCardHeight: 64,
  minLaneHeight: 140,
  laneLabelWidth: 160,
  titleGap: 100,
  /** How close (in canvas units) a free text must be to a card to count as its note. */
  noteDistance: 120,
  /** Room left under a card that an arrow to another column starts or ends at, for the arrow to run through. */
  linkRoom: 56,
} as const;

const CARD_WIDTH = LAYOUT.columnWidth - 2 * LAYOUT.padding;
/** Sticky-note fills, from Excalidraw's own palette so its colour picker shows them. */
export const CARD_FILLS: Record<CardColor, string> = {
  grey: "#ced4da",
  red: "#ffc9c9",
  orange: "#ffd8a8",
  yellow: "#ffec99",
  green: "#b2f2bb",
  blue: "#a5d8ff",
  purple: "#d0bfff",
};
const PAPER = "#fdfcf8";
const NOTE_INK = "#868e96";
const LANE_LINE = "#343a40";

/**
 * The ids e39g gives the elements it draws, so they can be found again. Board ids can't contain ":",
 * so "e39g:<kind>:<id>" never collides, unlike ids such as "e39g-card-<id>-text" did for a card
 * whose id ends in "-text".
 */
export const elementIds = {
  title: "e39g:title",
  column: (id: string) => `e39g:column:${id}`,
  lane: (id: string) => `e39g:lane:${id}`,
  laneLabel: (id: string) => `e39g:lane-label:${id}`,
  laneDivider: (id: string) => `e39g:lane-divider:${id}`,
  card: (id: string) => `e39g:card:${id}`,
  cardText: (id: string) => `e39g:card-text:${id}`,
  link: (i: number) => `e39g:link:${i}`,
  linkLabel: (i: number) => `e39g:link-label:${i}`,
  note: (i: number) => `e39g:note:${i}`,
};

/** Data e39g keeps on each element it draws, under customData.e39g. */
export type E39gData =
  | { kind: "title"; template: "kanban"; font?: FontName }
  | { kind: "column"; id: string }
  | { kind: "lane"; id: string }
  | { kind: "lane-label"; lane: string }
  | { kind: "lane-divider" }
  | { kind: "card"; id: string; data?: Record<string, unknown> }
  | { kind: "link" }
  | { kind: "note"; near?: string };

const tag = (data: E39gData) => ({ e39g: data });

interface Placed {
  card: KanbanCard;
  wrapped: string;
  height: number;
  /** Room under the card for an arrow running under it. */
  room: number;
  notes: { text: string; wrapped: string; height: number }[];
}

/** Turn a kanban board file into an Excalidraw drawing. */
export function draftKanban(board: KanbanBoard): ExScene {
  const { columnWidth, columnGap, padding, cardGap } = LAYOUT;
  const font = board.font ?? DEFAULT_FONT;
  const wrap = (t: string, width: number, size: number) => wrapText(t, width, size, font);
  const lanes = board.lanes?.length ? board.lanes : [undefined];
  const notesNear = new Map<string, string[]>();
  const looseNotes: string[] = [];
  for (const note of board.notes ?? []) {
    if (note.near) notesNear.set(note.near, [...(notesNear.get(note.near) ?? []), note.text]);
    else looseNotes.push(note.text);
  }

  // Arrows between columns run under their cards, so those cards get room below.
  const columnOf = new Map(board.cards.map((c) => [c.id, c.column]));
  const under = new Set<string>();
  for (const link of board.links ?? [])
    if (columnOf.get(link.from) !== columnOf.get(link.to)) under.add(link.from).add(link.to);

  // Size every card, then each lane from its tallest cell.
  const cells = new Map<string, Placed[]>();
  const cellKey = (column: string, lane: string | undefined) => `${column}\u0000${lane ?? ""}`;
  for (const card of board.cards) {
    const wrapped = wrap(card.text, CARD_WIDTH - 2 * padding, FONT_SIZE);
    const height = Math.max(LAYOUT.minCardHeight, textHeight(wrapped, FONT_SIZE) + 2 * padding);
    const notes = (notesNear.get(card.id) ?? []).map((t) => {
      const w = wrap(t, CARD_WIDTH, SMALL_FONT_SIZE);
      return { text: t, wrapped: w, height: textHeight(w, SMALL_FONT_SIZE) };
    });
    const key = cellKey(card.column, card.lane);
    const room = under.has(card.id) ? LAYOUT.linkRoom : 0;
    cells.set(key, [...(cells.get(key) ?? []), { card, wrapped, height, room, notes }]);
  }
  const stackHeight = (items: Placed[]) =>
    items.reduce((sum, p) => sum + p.height + p.room + p.notes.reduce((s, n) => s + n.height + 8, 0) + cardGap, 0);
  const laneHeights = lanes.map((lane) =>
    Math.max(
      LAYOUT.minLaneHeight,
      ...board.columns.map((c) => stackHeight(cells.get(cellKey(c.id, lane?.id)) ?? []) + 2 * padding),
    ),
  );
  const laneTops = laneHeights.map((_, i) => laneHeights.slice(0, i).reduce((a, b) => a + b, 0));
  const boardHeight = laneHeights.reduce((a, b) => a + b, 0);
  const boardWidth = board.columns.length * columnWidth + (board.columns.length - 1) * columnGap;
  const hasLanes = lanes[0] !== undefined;
  const left = hasLanes ? -LAYOUT.laneLabelWidth : 0;

  const elements: ExElement[] = [];
  elements.push(
    text(elementIds.title, left, -LAYOUT.titleGap, board.title, {
      fontSize: 36,
      font,
      customData: tag(board.font ? { kind: "title", template: "kanban", font: board.font } : { kind: "title", template: "kanban" }),
    }),
  );

  // Lanes are locked, see-through bands behind the columns, so dragging cards never moves them.
  // A dashed line marks where one lane ends and the next begins.
  if (hasLanes) {
    lanes.forEach((lane, i) => {
      if (!lane) return;
      elements.push(
        rectangle(elementIds.lane(lane.id), left, laneTops[i], boardWidth - left, laneHeights[i], {
          stroke: "transparent",
          locked: true,
          customData: tag({ kind: "lane", id: lane.id }),
        }),
      );
      if (i > 0)
        elements.push(
          line(elementIds.laneDivider(lane.id), left, laneTops[i], boardWidth - left, {
            color: LANE_LINE,
            dashed: true,
            locked: true,
            customData: tag({ kind: "lane-divider" }),
          }),
        );
      const label = wrap(lane.label, LAYOUT.laneLabelWidth - 2 * padding, FONT_SIZE);
      elements.push(
        text(elementIds.laneLabel(lane.id), left + padding, laneTops[i] + padding, label, {
          originalText: lane.label,
          font,
          locked: true,
          customData: tag({ kind: "lane-label", lane: lane.id }),
        }),
      );
    });
  }

  // Each column is a frame; its cards sit inside it.
  const cardBoxes = new Map<string, ExElement>();
  board.columns.forEach((column, ci) => {
    const frameId = elementIds.column(column.id);
    const x = ci * (columnWidth + columnGap);
    elements.push(frame(frameId, x, 0, columnWidth, boardHeight, column.label, tag({ kind: "column", id: column.id })));
    lanes.forEach((lane, li) => {
      let y = laneTops[li] + padding;
      for (const placed of cells.get(cellKey(column.id, lane?.id)) ?? []) {
        const { card } = placed;
        const box = rectangle(elementIds.card(card.id), x + padding, y, CARD_WIDTH, placed.height, {
          fill: CARD_FILLS[card.color ?? "grey"],
          stroke: "transparent",
          customData: tag(card.data ? { kind: "card", id: card.id, data: card.data } : { kind: "card", id: card.id }),
        });
        box.frameId = frameId;
        box.boundElements = [{ type: "text", id: elementIds.cardText(card.id) }];
        const label = text(elementIds.cardText(card.id), box.x + padding, 0, placed.wrapped, {
          containerId: box.id,
          width: CARD_WIDTH - 2 * padding,
          originalText: card.text,
          font,
        });
        label.y = box.y + (placed.height - label.height) / 2;
        label.frameId = frameId;
        elements.push(box, label);
        cardBoxes.set(card.id, box);
        y += placed.height + placed.room + 8;
        for (const note of placed.notes) {
          const n = text(elementIds.note(elements.length), x + padding, y, note.wrapped, {
            fontSize: SMALL_FONT_SIZE,
            color: NOTE_INK,
            originalText: note.text,
            font,
            customData: tag({ kind: "note", near: card.id }),
          });
          n.frameId = frameId;
          elements.push(n);
          y += note.height + 8;
        }
        y += cardGap - 8;
      }
    });
  });

  // Loose notes sit far enough below the board not to read as any card's note.
  let noteY = boardHeight + LAYOUT.noteDistance + 40;
  for (const note of looseNotes) {
    const wrapped = wrap(note, 2 * columnWidth, SMALL_FONT_SIZE);
    elements.push(
      text(elementIds.note(elements.length), 0, noteY, wrapped, {
        fontSize: SMALL_FONT_SIZE,
        color: NOTE_INK,
        originalText: note,
        font,
        customData: tag({ kind: "note" }),
      }),
    );
    noteY += textHeight(wrapped, SMALL_FONT_SIZE) + 12;
  }

  const links = board.links ?? [];
  const isAcross = (link: KanbanLink) => link.from !== link.to && columnOf.get(link.from) !== columnOf.get(link.to);
  const bottomSlots = bottomAttachments(links, cardBoxes, isAcross);
  // Horizontal runs already drawn, so a second arrow along the same line moves up a little.
  const runs: { y: number; x1: number; x2: number }[] = [];
  links.forEach((link, i) => {
    const from = cardBoxes.get(link.from);
    const to = cardBoxes.get(link.to);
    if (!from || !to) return;
    const id = elementIds.link(i);
    // Between columns, an elbow arrow runs down from the bottom of one card, across through the
    // room left under both cards, and up into the bottom of the other, so neither it nor its label
    // hides in the gap. In one column, it runs straight down or up.
    const across = isAcross(link);
    const bottom = (b: ExElement, fraction: number) => ({
      x: b.x + b.width * fraction,
      y: b.y + b.height + 4,
      fixedPoint: [fraction, (b.height + 4) / b.height] as [number, number],
    });
    const start = across ? bottom(from, bottomSlots.get(`${i}:start`) ?? 0.5) : edgePoint(from, to);
    const end = across ? bottom(to, bottomSlots.get(`${i}:end`) ?? 0.5) : edgePoint(to, from);
    let underY = across ? Math.max(start.y, end.y) + LAYOUT.linkRoom - 20 : undefined;
    if (underY !== undefined) {
      const x1 = Math.min(start.x, end.x);
      const x2 = Math.max(start.x, end.x);
      const lowest = Math.max(start.y, end.y) + 10;
      while (underY - 10 >= lowest && runs.some((r) => r.y === underY && r.x1 < x2 && x1 < r.x2)) underY -= 10;
      runs.push({ y: underY, x1, x2 });
    }
    const a = arrow(id, { ...start, elementId: from.id }, { ...end, elementId: to.id }, tag({ kind: "link" }), underY);
    from.boundElements = [...(from.boundElements ?? []), { type: "arrow", id }];
    to.boundElements = [...(to.boundElements ?? []), { type: "arrow", id }];
    elements.push(a);
    if (link.label) {
      a.boundElements = [{ type: "text", id: elementIds.linkLabel(i) }];
      const mid = { x: (start.x + end.x) / 2, y: underY ?? (start.y + end.y) / 2 };
      const label = text(elementIds.linkLabel(i), 0, 0, link.label, { fontSize: SMALL_FONT_SIZE, font, containerId: id });
      label.x = mid.x - label.width / 2;
      label.y = mid.y - label.height / 2;
      elements.push(label);
    }
  });

  return scene(elements, font, {
    viewBackgroundColor: PAPER,
    currentItemBackgroundColor: CARD_FILLS.grey,
    currentItemFillStyle: "solid",
    currentItemRoundness: "sharp",
  });
}

/**
 * Where each arrow between columns meets a card's bottom edge, as a fraction of the card's width,
 * keyed `<link index>:start` or `<link index>:end`. A card with one such arrow keeps it at the
 * middle. With more, they spread out so none share a line, ordered by where the other card is,
 * so arrows heading left sit on the left. When an arrow in the same column leaves or enters the
 * card's bottom, the middle stays free for it: arrows to the left of the card take the left half,
 * the rest the right half.
 */
function bottomAttachments(
  links: KanbanLink[],
  boxes: Map<string, ExElement>,
  isAcross: (link: KanbanLink) => boolean,
): Map<string, number> {
  const centreX = (b: ExElement) => b.x + b.width / 2;
  const uses = new Map<string, { key: string; towardX: number }[]>();
  const middleTaken = new Set<string>();
  links.forEach((link, i) => {
    const from = boxes.get(link.from);
    const to = boxes.get(link.to);
    if (!from || !to || link.from === link.to) return;
    if (!isAcross(link)) {
      // A straight arrow in one column leaves the upper card's bottom.
      middleTaken.add(from.y < to.y ? link.from : link.to);
      return;
    }
    uses.set(link.from, [...(uses.get(link.from) ?? []), { key: `${i}:start`, towardX: centreX(to) }]);
    uses.set(link.to, [...(uses.get(link.to) ?? []), { key: `${i}:end`, towardX: centreX(from) }]);
  });
  const slots = new Map<string, number>();
  const spread = (list: { key: string }[], lo: number, hi: number) =>
    list.forEach((u, k) => slots.set(u.key, lo + ((hi - lo) * (k + 1)) / (list.length + 1)));
  for (const [card, list] of uses) {
    const sorted = [...list].sort((a, b) => a.towardX - b.towardX || (a.key < b.key ? -1 : 1));
    if (!middleTaken.has(card)) {
      spread(sorted, 0, 1);
      continue;
    }
    const x = centreX(boxes.get(card)!);
    spread(sorted.filter((u) => u.towardX < x), 0, 0.5);
    spread(sorted.filter((u) => u.towardX >= x), 0.5, 1);
  }
  return slots;
}

/** Where a line from the centre of `from` toward the centre of `to` leaves `from`'s box. */
function edgePoint(from: ExElement, to: ExElement) {
  const cx = from.x + from.width / 2;
  const cy = from.y + from.height / 2;
  const dx = to.x + to.width / 2 - cx;
  const dy = to.y + to.height / 2 - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const t = Math.min(dx ? from.width / 2 / Math.abs(dx) : Infinity, dy ? from.height / 2 / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t };
}
