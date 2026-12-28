// Works out when every task on a gantt board happens, from the estimates, the arrows and each
// owner's hours. Kept pure, so draft and read share one answer.
import { MIN_SITTING, ownerOf, type GanttBoard, type GanttTask, type WorkerHours } from "./schema.js";
import { DAY, dayOf, isWeekend, parseClock, parseEstimate, parseTime } from "./time.js";

/** A stretch of time, in minutes, from its start up to its end. */
export type Stretch = [start: number, end: number];

export interface Placed {
  start: number;
  end: number;
  /** The stretches it is worked on: one, or several for a task done over several sittings. */
  sittings: Stretch[];
}

/** An owner's hours on one day. An owner with no hours in the calendar works all day. */
function hoursOn(worker: WorkerHours | undefined, day: number): Stretch[] {
  const anyHours = worker?.every ?? worker?.weekdays ?? worker?.weekends;
  if (!worker || !anyHours) return [[day * DAY, (day + 1) * DAY]];
  const list = worker.every ?? (isWeekend(day) ? worker.weekends : worker.weekdays) ?? [];
  return list.map(([from, to]) => [day * DAY + parseClock(from)!, day * DAY + parseClock(to)!]);
}

/** An owner's hours between two times, with hours that meet, such as at midnight, joined into one stretch. */
export function workingHours(worker: WorkerHours | undefined, from: number, to: number): Stretch[] {
  const out: Stretch[] = [];
  for (let day = dayOf(from); day * DAY < to; day++)
    for (const [a, b] of hoursOn(worker, day)) {
      const [start, end] = [Math.max(a, from), Math.min(b, to)];
      if (start >= end) continue;
      const last = out.at(-1);
      if (last && last[1] === start) last[1] = end;
      else out.push([start, end]);
    }
  return out;
}

/** What is left of some stretches after taking others, sorted by start, out of them. */
function without(stretches: Stretch[], busy: Stretch[]): Stretch[] {
  return stretches.flatMap(([from, to]) => {
    const out: Stretch[] = [];
    let at = from;
    for (const [a, b] of busy) {
      if (b <= at || a >= to) continue;
      if (a > at) out.push([at, a]);
      at = Math.max(at, b);
    }
    if (at < to) out.push([at, to]);
    return out;
  });
}

const FORTNIGHT = 14 * DAY;

/** The first stretches from `from` on that hold `length` minutes of work, inside the owner's free hours. */
function place(worker: WorkerHours | undefined, busy: Stretch[], from: number, length: number, split: boolean): Stretch[] {
  // No single stretch of the owner's hours may be long enough: then the work is split after all.
  // Hours repeat every week, so a stretch that fills two weeks never ends.
  const longest = Math.max(0, ...workingHours(worker, from, from + FORTNIGHT).map(([a, b]) => (b - a === FORTNIGHT ? Infinity : b - a)));
  const whole = !split && length <= longest;
  // Every owner works some hours each week, so looking further ahead always finds room.
  for (let ahead = FORTNIGHT; ; ahead *= 2) {
    const free = without(workingHours(worker, from, from + ahead), busy);
    if (whole) {
      const fit = free.find(([a, b]) => b - a >= length);
      if (fit) return [[fit[0], fit[0] + length]];
      continue;
    }
    const out: Stretch[] = [];
    let left = length;
    for (const [a, b] of free) {
      if (b - a < Math.min(MIN_SITTING, left)) continue;
      const take = Math.min(left, b - a);
      out.push([a, a + take]);
      left -= take;
      if (!left) return out;
    }
  }
}

/**
 * Place every task: after everything that blocks it, never before now, inside its owner's hours, and one
 * at a time unless the owner works in parallel. Tasks take their hours in file order, those in progress
 * first, and "any time" work only once every task that isn't waiting on it has its hours.
 */
export function schedule(board: Pick<GanttBoard, "now" | "calendar" | "tasks">): Map<string, Placed> {
  const now = parseTime(board.now)!;
  const calendar = board.calendar ?? {};
  const placed = new Map<string, Placed>();
  const blockers = new Map<string, string[]>(board.tasks.map((t) => [t.id, []]));
  for (const t of board.tasks) for (const to of t.blocks ?? []) blockers.get(to)?.push(t.id);
  const busy = new Map<string, Stretch[]>();
  const turn = (t: GanttTask) => (t.status === "done" ? 0 : (t.filler ? 3 : 1) + (t.status === "doing" ? 0 : 1));

  const left = new Set(board.tasks);
  while (left.size) {
    // A done task has its time already, whatever is still in front of it.
    const ready = [...left].filter((t) => t.status === "done" || blockers.get(t.id)!.every((b) => placed.has(b)));
    if (!ready.length) throw new Error("The tasks block each other in a loop.");
    const task = ready.reduce((best, t) => (turn(t) < turn(best) ? t : best));
    left.delete(task);
    const length = parseEstimate(task.estimate)!;
    if (task.status === "done") {
      const end = task.finished === undefined ? now : parseTime(task.finished)!;
      placed.set(task.id, { start: end - length, end, sittings: [[end - length, end]] });
      continue;
    }
    const earliest = Math.max(now, task.notBefore === undefined ? now : parseTime(task.notBefore)!, ...blockers.get(task.id)!.map((b) => placed.get(b)!.end));
    const owner = ownerOf(task);
    const worker = owner !== undefined && Object.hasOwn(calendar, owner) ? calendar[owner] : undefined;
    const alone = owner !== undefined && !worker?.parallel;
    const taken = alone ? (busy.get(owner) ?? []) : [];
    const sittings = place(worker, taken, earliest, length, task.split ?? false);
    if (alone) busy.set(owner, [...taken, ...sittings].sort((a, b) => a[0] - b[0]));
    placed.set(task.id, { start: sittings[0][0], end: sittings.at(-1)![1], sittings });
  }
  return placed;
}

/** The task whose end is the plan's finish: the last goal to end, or, without a goal, the last unfinished task. */
export function finishOf(board: Pick<GanttBoard, "tasks">, placed: Map<string, Placed>): { task: GanttTask; end: number } | undefined {
  const goals = board.tasks.filter((t) => t.kind === "goal");
  const among = goals.length ? goals : board.tasks.filter((t) => t.status !== "done");
  let last: { task: GanttTask; end: number } | undefined;
  for (const task of among) {
    const end = placed.get(task.id)!.end;
    if (!last || end > last.end) last = { task, end };
  }
  return last;
}
