import { DEPENDENCIES_SCHEMA_URL, type DependenciesBoard } from "./schema.js";

/**
 * Write a dependencies board file's JSON with keys in a fixed order and empty
 * optional parts left out, so the same board always gives the same text and
 * git diffs show only real changes.
 */
export function formatDependenciesBoard(board: DependenciesBoard): string {
  const out: Record<string, unknown> = {
    $schema: DEPENDENCIES_SCHEMA_URL,
    template: "dependencies",
    title: board.title,
    ...(board.font ? { font: board.font } : {}),
  };
  const groups = Object.entries(board.groups ?? {});
  if (groups.length) out.groups = Object.fromEntries(groups.map(([field, values]) => [field, values.map((v) => ({ id: v.id, label: v.label }))]));
  if (board.lanes !== undefined) out.lanes = board.lanes;
  out.tasks = board.tasks.map((t) => {
    const task: Record<string, unknown> = { id: t.id };
    const own = Object.entries(t.groups ?? {});
    if (own.length) task.groups = Object.fromEntries(own);
    task.text = t.text;
    if (t.status) task.status = t.status;
    if (t.blocks?.length) task.blocks = [...t.blocks];
    if (t.tag) task.tag = t.tag;
    if (t.data && Object.keys(t.data).length) task.data = t.data;
    return task;
  });
  if (board.notes?.length) out.notes = board.notes.map((n) => (n.near ? { text: n.text, near: n.near } : { text: n.text }));
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** A starter board for `e39g new dependencies`, with made-up content. */
export function starterDependenciesBoard(title = "My plan"): DependenciesBoard {
  return {
    template: "dependencies",
    title,
    groups: {
      owner: [
        { id: "you", label: "You" },
        { id: "agent", label: "Agents" },
      ],
    },
    lanes: "owner",
    tasks: [
      { id: "decide", groups: { owner: "you" }, text: "Replace these tasks with your own", status: "done", blocks: ["build"] },
      { id: "build", groups: { owner: "agent" }, text: "A task the agent is doing", status: "doing", blocks: ["review"], tag: "Example" },
      { id: "review", groups: { owner: "you" }, text: "Draw an arrow to add a blocker", blocks: ["ship"] },
      { id: "ship", groups: { owner: "agent" }, text: "Run e39g read to see your changes" },
    ],
    notes: [{ near: "review", text: "20 min" }],
  };
}
