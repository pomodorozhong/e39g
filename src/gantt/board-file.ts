import { GANTT_SCHEMA_URL, type GanttBoard } from "./schema.js";
import { DAY, dayOf, formatTime } from "./time.js";

/**
 * Write a gantt board file's JSON with keys in a fixed order and empty optional
 * parts left out, so the same board always gives the same text and git diffs
 * show only real changes.
 */
export function formatGanttBoard(board: GanttBoard): string {
  const out: Record<string, unknown> = {
    $schema: GANTT_SCHEMA_URL,
    template: "gantt",
    title: board.title,
    ...(board.font ? { font: board.font } : {}),
    ...(board.view ? { view: board.view } : {}),
    now: board.now,
  };
  const groups = Object.entries(board.groups ?? {});
  if (groups.length) out.groups = Object.fromEntries(groups.map(([field, values]) => [field, values.map((v) => ({ id: v.id, label: v.label }))]));
  const calendar = Object.entries(board.calendar ?? {});
  if (calendar.length)
    out.calendar = Object.fromEntries(
      calendar.map(([owner, w]) => [
        owner,
        {
          ...(w.every ? { every: w.every } : {}),
          ...(w.weekdays ? { weekdays: w.weekdays } : {}),
          ...(w.weekends ? { weekends: w.weekends } : {}),
          ...(w.parallel ? { parallel: true } : {}),
        },
      ]),
    );
  out.tasks = board.tasks.map((t) => {
    const task: Record<string, unknown> = { id: t.id };
    const own = Object.entries(t.groups ?? {});
    if (own.length) task.groups = Object.fromEntries(own);
    task.text = t.text;
    task.estimate = t.estimate;
    if (t.kind) task.kind = t.kind;
    if (t.status) task.status = t.status;
    if (t.finished) task.finished = t.finished;
    if (t.notBefore) task.notBefore = t.notBefore;
    if (t.split) task.split = true;
    if (t.filler) task.filler = true;
    if (t.blocks?.length) task.blocks = [...t.blocks];
    if (t.data && Object.keys(t.data).length) task.data = t.data;
    return task;
  });
  if (board.notes?.length) out.notes = board.notes.map((n) => (n.near ? { text: n.text, near: n.near } : { text: n.text }));
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** A starter board for `e39g new gantt`, with made-up content, planned from 09:00 on the day of `now`. */
export function starterGanttBoard(title: string | undefined, now: number): GanttBoard {
  return {
    template: "gantt",
    title: title ?? "My plan",
    now: formatTime(dayOf(now) * DAY + 9 * 60),
    groups: {
      owner: [
        { id: "you", label: "You" },
        { id: "agent", label: "Agents" },
      ],
    },
    calendar: {
      you: { every: [["09:00", "12:00"], ["13:00", "17:00"]] },
      agent: { every: [["00:00", "24:00"]] },
    },
    tasks: [
      { id: "decide", groups: { owner: "you" }, text: "Replace these tasks with your own", estimate: "30m", kind: "decision", blocks: ["build"] },
      { id: "build", groups: { owner: "agent" }, text: "Drag a bar to say when it may start", estimate: "2h", blocks: ["review"] },
      { id: "review", groups: { owner: "you" }, text: "Resize a bar to change its estimate", estimate: "1h", blocks: ["ship"] },
      { id: "ship", groups: { owner: "agent" }, text: "Run e39g read to see your changes", estimate: "30m", kind: "goal" },
    ],
  };
}
