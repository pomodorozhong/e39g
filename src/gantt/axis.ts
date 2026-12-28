// The time line across a gantt drawing: which hours get room, and how times and places on the canvas match.
import { workingHours, type Placed, type Stretch } from "./schedule.js";
import type { GanttBoard } from "./schema.js";
import { DAY, dayOf, HOUR, parseTime } from "./time.js";

/** Where the time line bends: a time in minutes and its x. Between two of these, time runs evenly. */
export type Knot = [minute: number, x: number];

export interface Axis {
  knots: Knot[];
  /** Hours nobody short of time works and nothing happens in, drawn narrower. */
  quiet: Stretch[];
  pxPerHour: number;
}

/** How wide the plan's busy hours are together, when that gives an hour a sensible width. */
const TARGET_WIDTH = 2400;
const MAX_HOUR = 60;
const MIN_HOUR = 16;
/** How wide a quiet hour is, as a share of a busy one. */
const QUIET_SHARE = 0.15;
/** Quiet hours are only drawn narrower when there are at least this many in a row. */
const MIN_QUIET = 3;

/** The hours of whoever has the fewest in a week: they decide when a plan moves. Undefined when everyone works any hour. */
function scarcestHours(board: GanttBoard, from: number, to: number): Stretch[] | undefined {
  const week = (hours: Stretch[]) => hours.reduce((sum, [a, b]) => sum + b - a, 0);
  const workers = Object.values(board.calendar ?? {})
    .map((w) => ({ w, week: week(workingHours(w, 0, 7 * DAY)) }))
    .filter((w) => w.week < 7 * DAY)
    .sort((a, b) => a.week - b.week);
  return workers.length ? workingHours(workers[0].w, from, to) : undefined;
}

/** Lay out the time line for a plan, starting at x = 0. */
export function buildAxis(board: GanttBoard, placed: Map<string, Placed>): Axis {
  const now = parseTime(board.now)!;
  // Tasks done long ago would stretch the line, so it starts at the day before now at the earliest.
  const oldest = (dayOf(now) - 1) * DAY;
  const all = [...placed.values()];
  const start = Math.max(oldest, Math.min(now, ...all.map((p) => p.start)));
  const from = Math.floor((start - HOUR) / HOUR) * HOUR;
  const last = Math.max(now, ...all.map((p) => p.end));
  const to = Math.max(Math.ceil(last / DAY) * DAY, Math.ceil((last + 3 * HOUR) / HOUR) * HOUR);

  const hours = (to - from) / HOUR;
  const busy = new Array<boolean>(hours).fill(false);
  const mark = ([a, b]: Stretch) => {
    for (let h = Math.max(0, Math.floor((a - from) / HOUR)); h < hours && from + h * HOUR < b; h++) busy[h] = true;
  };
  const scarce = scarcestHours(board, from, to);
  if (scarce) {
    scarce.forEach(mark);
    for (const p of all) p.sittings.forEach(mark);
    mark([now - 1, now + 1]);
    for (let h = 0; h < hours; ) {
      let end = h;
      while (end < hours && !busy[end]) end++;
      if (end - h < MIN_QUIET) busy.fill(true, h, end);
      h = end + 1;
    }
  } else busy.fill(true);

  const width = busy.reduce((sum, b) => sum + (b ? 1 : QUIET_SHARE), 0);
  const pxPerHour = Math.min(MAX_HOUR, Math.max(MIN_HOUR, Math.floor(TARGET_WIDTH / width)));
  const knots: Knot[] = [[from, 0]];
  const quiet: Stretch[] = [];
  for (let h = 0; h < hours; ) {
    let end = h;
    while (end < hours && busy[end] === busy[h]) end++;
    knots.push([from + end * HOUR, knots.at(-1)![1] + (end - h) * pxPerHour * (busy[h] ? 1 : QUIET_SHARE)]);
    if (!busy[h]) quiet.push([from + h * HOUR, from + end * HOUR]);
    h = end;
  }
  return { knots, quiet, pxPerHour };
}

/** Read one side of the knots from the other, running on past the ends at the nearest rate. */
function between(knots: Knot[], value: number, from: 0 | 1): number {
  const to = from === 0 ? 1 : 0;
  let i = 1;
  while (i < knots.length - 1 && value >= knots[i][from]) i++;
  const [a, b] = [knots[i - 1], knots[i]];
  return a[to] + ((value - a[from]) * (b[to] - a[to])) / (b[from] - a[from]);
}

export const xAt = (knots: Knot[], minute: number) => between(knots, minute, 0);
export const minuteAt = (knots: Knot[], x: number) => between(knots, x, 1);
