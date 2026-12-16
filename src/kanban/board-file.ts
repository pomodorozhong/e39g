import { KANBAN_SCHEMA_URL, type KanbanBoard } from "./schema.js";

/**
 * Write a board file's JSON with keys in a fixed order and empty optional
 * lists left out, so the same board always gives the same text and git
 * diffs show only real changes.
 */
export function formatKanbanBoard(board: KanbanBoard): string {
  const out: Record<string, unknown> = {
    $schema: KANBAN_SCHEMA_URL,
    template: "kanban",
    title: board.title,
    ...(board.font ? { font: board.font } : {}),
    columns: board.columns.map((c) => ({ id: c.id, label: c.label })),
  };
  if (board.lanes?.length) out.lanes = board.lanes.map((l) => ({ id: l.id, label: l.label }));
  out.cards = board.cards.map((c) => {
    const card: Record<string, unknown> = { id: c.id, column: c.column };
    if (c.lane !== undefined) card.lane = c.lane;
    card.text = c.text;
    if (c.color) card.color = c.color;
    if (c.data && Object.keys(c.data).length) card.data = c.data;
    return card;
  });
  if (board.links?.length)
    out.links = board.links.map((l) => (l.label ? { from: l.from, to: l.to, label: l.label } : { from: l.from, to: l.to }));
  if (board.notes?.length)
    out.notes = board.notes.map((n) => (n.near ? { text: n.text, near: n.near } : { text: n.text }));
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** A starter board for `e39g new kanban`, with made-up content. */
export function starterKanbanBoard(title = "My board"): KanbanBoard {
  return {
    template: "kanban",
    title,
    columns: [
      { id: "todo", label: "To do" },
      { id: "doing", label: "Doing" },
      { id: "done", label: "Done" },
    ],
    cards: [
      { id: "first-card", column: "todo", text: "Replace these cards with your own" },
      { id: "second-card", column: "todo", text: "Drag a card to another column" },
      { id: "third-card", column: "doing", text: "Run e39g read to see your changes" },
    ],
  };
}
