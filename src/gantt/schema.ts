import { z } from "zod";
import { findLoop } from "../dependencies/graph.js";
import { BoardFileError } from "../kanban/schema.js";
import { parseClock, parseEstimate, parseTime } from "./time.js";

export { BoardFileError };

/** Where the published JSON schema for gantt board files lives. */
export const GANTT_SCHEMA_URL = "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/gantt.json";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const ID_RULE = "use letters, digits, - and _, starting with a letter or digit";
const id = z.string().regex(ID_PATTERN, ID_RULE).describe("A stable id. e39g uses it to match this item on the drawing.");
const fieldKey = z.string().regex(ID_PATTERN, ID_RULE);

/** Words shown on the board. Spaces at either end are dropped, since the drawing can't keep them. */
const words = () => z.string().trim().min(1);

/** The group field that says who does a task. */
export const OWNER = "owner";

/** The shortest stretch of work the scheduler gives a task done in several sittings. */
export const MIN_SITTING = 15;

const time = () =>
  z
    .string()
    .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/, 'write a time as "2026-12-18T19:00"')
    .refine((v) => parseTime(v) !== null, "there is no such date and time");

const clockTime = z
  .string()
  .regex(/^\d\d:\d\d$/, 'write a time of day as "19:00"')
  .refine((v) => parseClock(v) !== null, "there is no such time of day");

const hours = () =>
  z
    .array(z.tuple([clockTime, clockTime]))
    .superRefine((list, ctx) => {
      let before = 0;
      list.forEach(([from, to], i) => {
        const [a, b] = [parseClock(from), parseClock(to)];
        if (a === null || b === null) return;
        if (b - a < MIN_SITTING) ctx.addIssue({ code: "custom", path: [i], message: `must end at least ${MIN_SITTING} minutes after it starts; split hours that pass midnight in two` });
        else if (a < before) ctx.addIssue({ code: "custom", path: [i], message: "must start after the hours before it end" });
        before = Math.max(before, b);
      });
    });

const workerHours = z
  .object({
    every: hours().optional().describe('The hours this worker works on every day, such as [["08:00", "24:00"]]. Use it alone, without weekdays and weekends.'),
    weekdays: hours().optional().describe("The hours on Monday to Friday. Left out, none."),
    weekends: hours().optional().describe("The hours on Saturday and Sunday. Left out, none."),
    parallel: z.boolean().optional().describe("true when this worker's tasks can run side by side, such as unattended runs. Left out, one task at a time."),
  })
  .strict()
  .superRefine((w, ctx) => {
    if (w.every && (w.weekdays || w.weekends)) ctx.addIssue({ code: "custom", path: ["every"], message: "use either every, or weekdays and weekends" });
    const lists = [w.every, w.weekdays, w.weekends].filter((l) => l !== undefined);
    if (lists.length && lists.every((l) => l.length === 0)) ctx.addIssue({ code: "custom", message: "has no hours at all, so nothing could ever be done" });
  });

const groupValue = z
  .object({
    id,
    label: words().describe("The name shown for this value, such as on its lane."),
  })
  .strict();

export const TASK_STATUSES = ["done", "doing"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_KINDS = ["decision", "goal"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export const VIEWS = ["bars", "lanes"] as const;
export type GanttView = (typeof VIEWS)[number];
export const DEFAULT_VIEW: GanttView = "bars";

const task = z
  .object({
    id,
    text: words().describe("What the task is, in a few words."),
    groups: z
      .record(fieldKey, id)
      .optional()
      .describe('The task\'s value for each group field it belongs to, such as { "owner": "you" }. The owner is who does it; without one, it is placed as if someone were always free for it.'),
    estimate: z
      .string()
      .refine((v) => parseEstimate(v) !== null, 'write an estimate as "45m", "2h" or "1h30m"')
      .describe('How long it takes, as "45m", "2h" or "1h30m". For a task in progress, how much is left.'),
    status: z
      .enum(TASK_STATUSES)
      .optional()
      .describe('"done", "doing" (in progress), or left out for not started. Blocked is worked out from the arrows, so it isn\'t a status.'),
    finished: time().optional().describe("When a done task was finished. Left out, it is drawn as ending now."),
    kind: z.enum(TASK_KINDS).optional().describe('"decision" for a choice someone makes, or "goal" for what the plan is for. Both stand out on the drawing.'),
    notBefore: time().optional().describe("The task starts no earlier than this. Dragging a bar sets it. Left out, the task starts as soon as it can."),
    split: z.boolean().optional().describe("true when the task can be done over several sittings. Left out, it is kept in one unless no stretch of its owner's hours is long enough."),
    filler: z.boolean().optional().describe('true for work to do "any time": it is placed in the hours the other tasks leave free.'),
    blocks: z.array(id).optional().describe("The ids of the tasks that can't start until this one is done."),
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

export const ganttBoardSchema = z
  .object({
    $schema: z.string().optional(),
    template: z.literal("gantt"),
    title: words().describe("The board's title, shown above it."),
    font: z
      .enum(["normal", "hand-drawn", "code"])
      .optional()
      .describe('The font for all text: "normal" (Nunito, the default), "hand-drawn" (Excalifont) or "code" (Comic Shanns).'),
    view: z.enum(VIEWS).optional().describe('How to draw the plan: "bars" (the default), one row per task, or "lanes", one lane per owner.'),
    now: time().describe("The time the plan is made for, as local time. Nothing unfinished is placed before it. Update it before drafting again."),
    groups: z.record(fieldKey, z.array(groupValue).min(1)).optional().describe("Group fields, each a list of its values. The owner field lists who does the work."),
    calendar: z.record(fieldKey, workerHours).optional().describe("When each owner works, by the owner's id. An owner left out works at any hour, one task at a time."),
    tasks: z.array(task).default([]).describe("The tasks, in the order of their rows. When two tasks want the same hours, the earlier one gets them."),
    notes: z.array(note).optional().describe("Short words next to a task, or under the board."),
  })
  .strict()
  .superRefine((board, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const groups = board.groups ?? {};
    const now = parseTime(board.now);

    for (const [field, values] of Object.entries(groups)) {
      const seen = new Set<string>();
      values.forEach((v, i) => {
        if (seen.has(v.id)) issue(["groups", field, i, "id"], `duplicate ${field} id "${v.id}"`);
        seen.add(v.id);
      });
    }
    const owners = Object.hasOwn(groups, OWNER) ? groups[OWNER].map((v) => v.id) : [];
    for (const worker of Object.keys(board.calendar ?? {})) if (!owners.includes(worker)) issue(["calendar", worker], `no owner has the id "${worker}"`);

    const taskIds = new Set<string>();
    board.tasks.forEach((t, i) => {
      if (taskIds.has(t.id)) issue(["tasks", i, "id"], `duplicate task id "${t.id}"`);
      taskIds.add(t.id);
      for (const [field, value] of Object.entries(t.groups ?? {})) {
        if (!Object.hasOwn(groups, field)) issue(["tasks", i, "groups", field], `no group field is called "${field}"`);
        else if (!groups[field].some((v) => v.id === value)) issue(["tasks", i, "groups", field], `no ${field} has the id "${value}"`);
      }
      if (t.finished !== undefined) {
        const finished = parseTime(t.finished);
        if (t.status !== "done") issue(["tasks", i, "finished"], "only a done task has a finish time");
        else if (finished !== null && now !== null && finished > now) issue(["tasks", i, "finished"], "is after the board's now");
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
        issue(["tasks"], `these tasks block each other in a loop, so none of them could ever start: ${[...loop, loop[0]].map((l) => `"${text.get(l)}"`).join(" → ")}`);
      }
    }

    board.notes?.forEach((n, i) => {
      if (n.near !== undefined && !taskIds.has(n.near)) issue(["notes", i, "near"], `no task has the id "${n.near}"`);
    });
  });

export type GanttBoard = z.output<typeof ganttBoardSchema>;
export type GanttTask = GanttBoard["tasks"][number];
export type GanttNote = NonNullable<GanttBoard["notes"]>[number];
export type WorkerHours = z.output<typeof workerHours>;

/** Who does a task, or undefined when nobody is named. */
export const ownerOf = (t: Pick<GanttTask, "groups">): string | undefined => (t.groups && Object.hasOwn(t.groups, OWNER) ? t.groups[OWNER] : undefined);

/** Parse and check a gantt board file's JSON value, with readable errors. */
export function parseGanttBoard(value: unknown): GanttBoard {
  const result = ganttBoardSchema.safeParse(value);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  ${i.path.length ? i.path.join(".") : "(file)"}: ${i.message}`);
  throw new BoardFileError(`The board file is not a valid gantt board:\n${lines.join("\n")}`);
}

/** The JSON schema published at GANTT_SCHEMA_URL, for editor autocomplete. */
export function ganttJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(ganttBoardSchema, { io: "input" }),
    $id: GANTT_SCHEMA_URL,
    title: "e39g gantt board",
  };
}
