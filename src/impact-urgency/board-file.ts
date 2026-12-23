import { IMPACT_URGENCY_SCHEMA_URL, type ImpactUrgencyBoard } from "./schema.js";

/**
 * Write an impact and urgency board file's JSON with keys in a fixed order and
 * empty optional parts left out, so the same board always gives the same text
 * and git diffs show only real changes.
 */
export function formatImpactUrgencyBoard(board: ImpactUrgencyBoard): string {
  const out: Record<string, unknown> = {
    $schema: IMPACT_URGENCY_SCHEMA_URL,
    template: "impact-urgency",
    title: board.title,
    ...(board.font ? { font: board.font } : {}),
  };
  const axes: Record<string, unknown> = {};
  for (const name of ["impact", "urgency"] as const) {
    const { low, high } = board.axes?.[name] ?? {};
    if (low || high) axes[name] = { ...(low ? { low } : {}), ...(high ? { high } : {}) };
  }
  if (Object.keys(axes).length) out.axes = axes;
  if (board.groups?.length) out.groups = board.groups.map((g) => ({ id: g.id, label: g.label, ...(g.color ? { color: g.color } : {}) }));
  out.tasks = board.tasks.map((t) => ({
    id: t.id,
    text: t.text,
    impact: t.impact,
    urgency: t.urgency,
    ...(t.effort ? { effort: t.effort } : {}),
    ...(t.group ? { group: t.group } : {}),
    ...(t.data && Object.keys(t.data).length ? { data: t.data } : {}),
  }));
  if (board.stop) out.stop = { after: board.stop.after, ...(board.stop.label ? { label: board.stop.label } : {}) };
  if (board.notes?.length) out.notes = board.notes.map((n) => (n.near ? { text: n.text, near: n.near } : { text: n.text }));
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** A starter board for `e39g new impact-urgency`, with made-up content. */
export function starterImpactUrgencyBoard(title = "My priorities"): ImpactUrgencyBoard {
  return {
    template: "impact-urgency",
    title,
    axes: { impact: { low: "Nice to have", high: "Really matters" }, urgency: { low: "Can wait", high: "Must happen now" } },
    tasks: [
      { id: "first", text: "Replace these tasks with your own", impact: 88, urgency: 84, effort: "hour" },
      { id: "second", text: "Drag a dot to change its place", impact: 78, urgency: 30, effort: "weeks" },
      { id: "third", text: "Resize a dot to change its effort", impact: 30, urgency: 72 },
      { id: "fourth", text: "Run e39g read to see your changes", impact: 18, urgency: 20, effort: "hour" },
    ],
    stop: { after: 2 },
  };
}
