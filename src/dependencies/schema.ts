import { z } from "zod";
import { BoardFileError } from "../kanban/schema.js";
import { findLoop } from "./graph.js";

export { BoardFileError };

/** Where the published JSON schema for dependencies board files lives. */
export const DEPENDENCIES_SCHEMA_URL = "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/dependencies.json";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const ID_RULE = "use letters, digits, - and _, starting with a letter or digit";
const id = z.string().regex(ID_PATTERN, ID_RULE).describe("A stable id. e39g uses it to match this item on the drawing.");

/** Words shown on the board. Spaces at either end are dropped, since the drawing can't keep them. */
const words = () => z.string().trim().min(1);

/** How long a tag may be, so it fits on one line above a card. */
export const MAX_TAG_LENGTH = 40;

const groupValue = z
  .object({
    id,
    label: words().describe("The name shown for this value, such as on its band."),
  })
  .strict();

export const TASK_STATUSES = ["done", "doing"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

const task = z
  .object({
    id,
    text: words().describe("What the task is, in a few words."),
    groups: z
      .record(z.string().regex(ID_PATTERN, ID_RULE), id)
      .optional()
      .describe('The task\'s value for each group field it belongs to, such as { "owner": "you", "pr": "search" }. One value per field.'),
    status: z
      .enum(TASK_STATUSES)
      .optional()
      .describe('"done", "doing" (in progress), or left out for not started. Blocked is worked out from the arrows, so it isn\'t a status.'),
    blocks: z.array(id).optional().describe("The ids of the tasks that can't start until this one is done."),
    tag: words()
      .max(MAX_TAG_LENGTH)
      .optional()
      .describe("A few words drawn in small caps above the card, such as the PR when the bands are owners. Free text; left out, no tag."),
    data: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("Your own fields, such as an issue number. e39g keeps them on the task and never reads them."),
  })
  .strict();

const note = z
  .object({
    text: words().describe("The note's words."),
    near: id.optional().describe("The id of the task the note sits next to. Left out, the note sits under the board."),
  })
  .strict();

export const dependenciesBoardSchema = z
  .object({
    $schema: z.string().optional(),
    template: z.literal("dependencies"),
    title: words().describe("The board's title, shown above it."),
    font: z
      .enum(["normal", "hand-drawn", "code"])
      .optional()
      .describe('The font for all text: "normal" (Nunito, the default), "hand-drawn" (Excalifont) or "code" (Comic Shanns).'),
    groups: z
      .record(z.string().regex(ID_PATTERN, ID_RULE), z.array(groupValue).min(1))
      .optional()
      .describe("Group fields, such as owner and pr, each a list of its values."),
    lanes: z
      .string()
      .optional()
      .describe("The group field drawn as bands, top to bottom. Left out, the board has one band."),
    tasks: z.array(task).default([]).describe("The tasks. File order breaks ties in the layout."),
    notes: z.array(note).optional().describe("Short words next to a task, or under the board."),
  })
  .strict()
  .superRefine((board, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const groups = board.groups ?? {};

    for (const [field, values] of Object.entries(groups)) {
      const seen = new Set<string>();
      values.forEach((v, i) => {
        if (seen.has(v.id)) issue(["groups", field, i, "id"], `duplicate ${field} id "${v.id}"`);
        seen.add(v.id);
      });
    }
    if (board.lanes !== undefined && !Object.hasOwn(groups, board.lanes)) issue(["lanes"], `no group field is called "${board.lanes}"`);

    const taskIds = new Set<string>();
    board.tasks.forEach((t, i) => {
      if (taskIds.has(t.id)) issue(["tasks", i, "id"], `duplicate task id "${t.id}"`);
      taskIds.add(t.id);
      for (const [field, value] of Object.entries(t.groups ?? {})) {
        if (!Object.hasOwn(groups, field)) issue(["tasks", i, "groups", field], `no group field is called "${field}"`);
        else if (!groups[field].some((v) => v.id === value)) issue(["tasks", i, "groups", field], `no ${field} has the id "${value}"`);
      }
    });

    let linksOk = true;
    board.tasks.forEach((t, i) => {
      const seen = new Set<string>();
      t.blocks?.forEach((b, j) => {
        if (!taskIds.has(b)) {
          issue(["tasks", i, "blocks", j], `no task has the id "${b}"`);
          linksOk = false;
        } else if (b === t.id) {
          issue(["tasks", i, "blocks", j], "a task can't block itself");
          linksOk = false;
        } else if (seen.has(b)) issue(["tasks", i, "blocks", j], `"${b}" is listed twice`);
        seen.add(b);
      });
    });
    if (linksOk) {
      const loop = findLoop(board.tasks);
      if (loop) {
        const text = new Map(board.tasks.map((t) => [t.id, t.text]));
        issue(["tasks"], `these tasks block each other in a loop, so none of them could ever start: ${[...loop, loop[0]].map((id) => `"${text.get(id)}"`).join(" → ")}`);
      }
    }

    board.notes?.forEach((n, i) => {
      if (n.near !== undefined && !taskIds.has(n.near)) issue(["notes", i, "near"], `no task has the id "${n.near}"`);
    });
  });

export type DependenciesBoard = z.output<typeof dependenciesBoardSchema>;
export type DependenciesTask = DependenciesBoard["tasks"][number];
export type DependenciesNote = NonNullable<DependenciesBoard["notes"]>[number];

/** Parse and check a dependencies board file's JSON value, with readable errors. */
export function parseDependenciesBoard(value: unknown): DependenciesBoard {
  const result = dependenciesBoardSchema.safeParse(value);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  ${i.path.length ? i.path.join(".") : "(file)"}: ${i.message}`);
  throw new BoardFileError(`The board file is not a valid dependencies board:\n${lines.join("\n")}`);
}

/** The JSON schema published at DEPENDENCIES_SCHEMA_URL, for editor autocomplete. */
export function dependenciesJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(dependenciesBoardSchema, { io: "input" }),
    $id: DEPENDENCIES_SCHEMA_URL,
    title: "e39g dependencies board",
  };
}
