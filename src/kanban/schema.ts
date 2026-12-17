import { z } from "zod";

/** Where the published JSON schema for kanban board files lives. */
export const KANBAN_SCHEMA_URL =
  "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/kanban.json";

const id = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "use letters, digits, - and _, starting with a letter or digit")
  .describe("A stable id. e39g uses it to match this item on the drawing.");

/** Words shown on the board. Spaces at either end are dropped, since the drawing can't keep them. */
const words = () => z.string().trim().min(1);

const column = z
  .object({
    id,
    label: words().describe("The column's name, shown on top of its frame."),
  })
  .strict();

const lane = z
  .object({
    id,
    label: words().describe("The lane's name, shown to the left of its band."),
  })
  .strict();

/** Card colours, named after their sticky-note fills. Grey is the default. */
export const CARD_COLORS = ["grey", "red", "orange", "yellow", "green", "blue", "purple"] as const;
export type CardColor = (typeof CARD_COLORS)[number];

const card = z
  .object({
    id,
    column: id.describe("The id of the column the card is in."),
    lane: id.optional().describe("The id of the lane the card is in. Required when the board has lanes."),
    text: words().describe("What the card says."),
    color: z
      .enum(CARD_COLORS)
      .optional()
      .describe('The card\'s colour. Leave it out for grey, the default; use another only to make a card stand out, such as "red" for high priority.'),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("Your own fields, such as an issue number. e39g keeps them on the card and never reads them."),
  })
  .strict();

const link = z
  .object({
    from: id.describe("The id of the card the arrow starts at."),
    to: id.describe("The id of the card the arrow points to."),
    label: words().optional().describe("Words on the arrow, such as \"waits on\"."),
  })
  .strict();

const note = z
  .object({
    text: words().describe("The note's words."),
    near: id.optional().describe("The id of the card the note sits next to. Left out, the note sits under the board."),
  })
  .strict();

export const kanbanBoardSchema = z
  .object({
    $schema: z.string().optional(),
    template: z.literal("kanban"),
    title: words().describe("The board's title, shown above it."),
    font: z
      .enum(["normal", "hand-drawn", "code"])
      .optional()
      .describe('The font for all text: "normal" (Nunito, the default), "hand-drawn" (Excalifont) or "code" (Comic Shanns).'),
    columns: z.array(column).min(1).describe("The columns, left to right."),
    lanes: z.array(lane).optional().describe("Optional swimlanes, top to bottom."),
    cards: z
      .array(card)
      .default([])
      .describe("The cards. Within one column and lane, they are drawn top to bottom in this order."),
    links: z.array(link).optional().describe("Arrows between cards."),
    notes: z.array(note).optional().describe("Free text on the board, outside any card."),
  })
  .strict()
  .superRefine((board, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });

    const columnIds = new Set<string>();
    board.columns.forEach((c, i) => {
      if (columnIds.has(c.id)) issue(["columns", i, "id"], `duplicate column id "${c.id}"`);
      columnIds.add(c.id);
    });

    const laneIds = new Set<string>();
    board.lanes?.forEach((l, i) => {
      if (laneIds.has(l.id)) issue(["lanes", i, "id"], `duplicate lane id "${l.id}"`);
      laneIds.add(l.id);
    });
    const hasLanes = (board.lanes?.length ?? 0) > 0;

    const cardIds = new Set<string>();
    board.cards.forEach((c, i) => {
      if (cardIds.has(c.id)) issue(["cards", i, "id"], `duplicate card id "${c.id}"`);
      cardIds.add(c.id);
      if (!columnIds.has(c.column)) issue(["cards", i, "column"], `no column has the id "${c.column}"`);
      if (hasLanes && c.lane === undefined) issue(["cards", i, "lane"], "the board has lanes, so each card needs one");
      if (!hasLanes && c.lane !== undefined) issue(["cards", i, "lane"], "the board has no lanes");
      if (hasLanes && c.lane !== undefined && !laneIds.has(c.lane))
        issue(["cards", i, "lane"], `no lane has the id "${c.lane}"`);
    });

    board.links?.forEach((l, i) => {
      if (!cardIds.has(l.from)) issue(["links", i, "from"], `no card has the id "${l.from}"`);
      if (!cardIds.has(l.to)) issue(["links", i, "to"], `no card has the id "${l.to}"`);
      if (l.from === l.to) issue(["links", i], "a link can't start and end at the same card");
    });

    board.notes?.forEach((n, i) => {
      if (n.near !== undefined && !cardIds.has(n.near)) issue(["notes", i, "near"], `no card has the id "${n.near}"`);
    });
  });

export type KanbanBoard = z.output<typeof kanbanBoardSchema>;
export type KanbanCard = KanbanBoard["cards"][number];
export type KanbanLink = NonNullable<KanbanBoard["links"]>[number];
export type KanbanNote = NonNullable<KanbanBoard["notes"]>[number];

export class BoardFileError extends Error {}

/** Parse and check a kanban board file's JSON value, with readable errors. */
export function parseKanbanBoard(value: unknown): KanbanBoard {
  const result = kanbanBoardSchema.safeParse(value);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  ${i.path.length ? i.path.join(".") : "(file)"}: ${i.message}`);
  throw new BoardFileError(`The board file is not a valid kanban board:\n${lines.join("\n")}`);
}

/** The JSON schema published at KANBAN_SCHEMA_URL, for editor autocomplete. */
export function kanbanJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(kanbanBoardSchema, { io: "input" }),
    $id: KANBAN_SCHEMA_URL,
    title: "e39g kanban board",
  };
}
