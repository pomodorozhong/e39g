import { z } from "zod";
import { BoardFileError } from "../kanban/schema.js";

export { BoardFileError };

/** Where the published JSON schema for impact and urgency board files lives. */
export const IMPACT_URGENCY_SCHEMA_URL = "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/impact-urgency.json";

const id = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "use letters, digits, - and _, starting with a letter or digit")
  .describe("A stable id. e39g uses it to match this item on the drawing.");

/** Words shown on the board. Spaces at either end are dropped, since the drawing can't keep them. */
const words = () => z.string().trim().min(1);

/** How long the words at an end of an axis may be, so both ends fit beside the axis's name. */
export const MAX_AXIS_WORDS = 30;

export const EFFORTS = ["hour", "day", "weeks"] as const;
export type Effort = (typeof EFFORTS)[number];
export const DEFAULT_EFFORT: Effort = "day";

export const AXIS_WORDS = {
  impact: { low: "Nice to have", high: "Really matters" },
  urgency: { low: "Can wait", high: "Must happen now" },
} as const;
export const DEFAULT_STOP_LABEL = "This week stops here";

/** The colours a group can have, in the order groups without one get them. Red comes last, since the stop line is red. */
export const GROUP_COLORS = ["blue", "purple", "orange", "green", "yellow", "red"] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

const score = () => z.number().min(0).max(100);

const task = z
  .object({
    id,
    text: words().describe("What the task is, in a few words."),
    impact: score().describe("How much the task matters, from 0 to 100. Over 50 is high impact."),
    urgency: score().describe("How soon the task must happen, from 0 to 100. Over 50 is urgent."),
    effort: z
      .enum(EFFORTS)
      .optional()
      .describe('Roughly how long it takes, drawn as the size of its dot: "hour", "day" (the default) or "weeks".'),
    group: id.optional().describe("The id of the group the task belongs to, shown by its dot's colour."),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("Your own fields, such as an issue number. e39g keeps them on the task and never reads them."),
  })
  .strict();

const group = z
  .object({
    id,
    label: words().describe("The group's name, shown in the key under the title."),
    color: z.enum(GROUP_COLORS).optional().describe("The colour of the group's dots. Left out, the group gets the next colour no other group uses."),
  })
  .strict();

const axis = (what: string) =>
  z
    .object({
      low: words().max(MAX_AXIS_WORDS).optional().describe(`What the low end of ${what} means, in plain words.`),
      high: words().max(MAX_AXIS_WORDS).optional().describe(`What the high end of ${what} means, in plain words.`),
    })
    .strict();

const note = z
  .object({
    text: words().describe("The note's words."),
    near: id.optional().describe("The id of the task the note sits next to. Left out, the note sits under the board."),
  })
  .strict();

export const impactUrgencyBoardSchema = z
  .object({
    $schema: z.string().optional(),
    template: z.literal("impact-urgency"),
    title: words().describe("The board's title, shown above it."),
    font: z
      .enum(["normal", "hand-drawn", "code"])
      .optional()
      .describe('The font for all text: "normal" (Nunito, the default), "hand-drawn" (Excalifont) or "code" (Comic Shanns).'),
    axes: z
      .object({ impact: axis("impact").optional(), urgency: axis("urgency").optional() })
      .strict()
      .optional()
      .describe("Plain words for the ends of the axes, such as what high impact means on this board."),
    groups: z
      .array(group)
      .max(GROUP_COLORS.length)
      .optional()
      .describe("Groups of tasks, such as projects, each with its own colour. With groups, dots are coloured; left out, they are black above the stop line and grey below it."),
    tasks: z.array(task).default([]).describe("The tasks. Their order on the board comes from impact and urgency; file order only breaks ties."),
    stop: z
      .object({
        after: z.number().int().min(0).describe("How many tasks, counted from the first, sit above the line."),
        label: words().optional().describe(`The words on the line. Left out, "${DEFAULT_STOP_LABEL}".`),
      })
      .strict()
      .optional()
      .describe("A line across the ordered list, under the last task there is room for. Left out, no line."),
    notes: z.array(note).optional().describe("Short words next to a task, or under the board."),
  })
  .strict()
  .superRefine((board, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const groupIds = new Set<string>();
    const colors = new Set<string>();
    board.groups?.forEach((g, i) => {
      if (groupIds.has(g.id)) issue(["groups", i, "id"], `duplicate group id "${g.id}"`);
      groupIds.add(g.id);
      if (g.color && colors.has(g.color)) issue(["groups", i, "color"], `another group is already ${g.color}`);
      if (g.color) colors.add(g.color);
    });
    const taskIds = new Set<string>();
    board.tasks.forEach((t, i) => {
      if (t.group !== undefined && !groupIds.has(t.group)) issue(["tasks", i, "group"], `no group has the id "${t.group}"`);
      if (taskIds.has(t.id)) issue(["tasks", i, "id"], `duplicate task id "${t.id}"`);
      taskIds.add(t.id);
    });
    board.notes?.forEach((n, i) => {
      if (n.near !== undefined && !taskIds.has(n.near)) issue(["notes", i, "near"], `no task has the id "${n.near}"`);
    });
  });

export type ImpactUrgencyBoard = z.output<typeof impactUrgencyBoardSchema>;
export type ImpactUrgencyTask = ImpactUrgencyBoard["tasks"][number];
export type ImpactUrgencyGroup = NonNullable<ImpactUrgencyBoard["groups"]>[number];
export type ImpactUrgencyNote = NonNullable<ImpactUrgencyBoard["notes"]>[number];

/** Parse and check an impact and urgency board file's JSON value, with readable errors. */
export function parseImpactUrgencyBoard(value: unknown): ImpactUrgencyBoard {
  const result = impactUrgencyBoardSchema.safeParse(value);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  ${i.path.length ? i.path.join(".") : "(file)"}: ${i.message}`);
  throw new BoardFileError(`The board file is not a valid impact-urgency board:\n${lines.join("\n")}`);
}

/** The JSON schema published at IMPACT_URGENCY_SCHEMA_URL, for editor autocomplete. */
export function impactUrgencyJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(impactUrgencyBoardSchema, { io: "input" }),
    $id: IMPACT_URGENCY_SCHEMA_URL,
    title: "e39g impact-urgency board",
  };
}
