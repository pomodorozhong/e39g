// Finds a way for an arrow around what is on the board. A gantt drawing has bars of any width at any
// place, so arrows can't follow fixed shapes as they do between a dependencies board's columns.

export type Point = [x: number, y: number];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A place an arrow can leave from: where it touches, and the first point after a short straight run out. */
export interface Exit {
  at: Point;
  out: Point;
}

/** How long an arrow's last run is, so its head has room; it may be as short as LEAST_LEAD, at a cost. */
export const LEAD = 18;
const LEAST_LEAD = 10;

/** How far a run keeps from boxes. */
const CLEAR = 5;
/** Two runs side by side closer than this look like one line. */
const TOUCH = 8;
/** More grid lines than this one way are thinned out. */
const CROWDED = 300;
const COST = { through: 4000, along: 900, cross: 40, bend: 30, short: 20 } as const;

interface Run {
  a: Point;
  b: Point;
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1));

type Span = [from: number, to: number];

/** What a run along one line of the grid meets: boxes, arrows that lie along it, and arrows that cross it. */
interface Line {
  boxes: Span[];
  along: Span[];
  crossings: number[];
}

/** What there is on the line across the board at `at`, level or upright. */
function lineAt(level: boolean, at: number, boxes: Box[], runs: Run[]): Line {
  const [along, across] = level ? ([0, 1] as const) : ([1, 0] as const);
  const line: Line = { boxes: [], along: [], crossings: [] };
  for (const box of boxes) {
    const wide: Span = [box.x - CLEAR, box.x + box.width + CLEAR];
    const high: Span = [box.y - CLEAR, box.y + box.height + CLEAR];
    const [lengthwise, sideways] = level ? [wide, high] : [high, wide];
    if (at > sideways[0] && at < sideways[1]) line.boxes.push(lengthwise);
  }
  for (const r of runs) {
    if ((r.a[1] === r.b[1]) === level) {
      if (Math.abs(r.a[across] - at) < TOUCH) line.along.push([r.a[along], r.b[along]]);
    } else if (overlap(r.a[across], r.b[across], at, at + 0.01) >= 0) line.crossings.push(r.a[along]);
  }
  return line;
}

/** What a straight run along a line costs: its length, and much more for passing through a box or lying along another arrow. */
function runCost(from: number, to: number, line: Line): number {
  let cost = Math.abs(to - from);
  if (!cost) return 0;
  for (const [a, b] of line.boxes) if (overlap(from, to, a, b) > 0) cost += COST.through;
  for (const [a, b] of line.along) if (overlap(from, to, a, b) > 0) cost += COST.along;
  for (const at of line.crossings) if (overlap(from, to, at, at + 0.01) >= 0) cost += COST.cross;
  return cost;
}

/** The smallest-first queue the search takes its next step from. */
class Queue {
  private readonly costs: number[] = [];
  private readonly values: number[] = [];
  private swap(i: number, j: number) {
    const { costs, values } = this;
    const [cost, value] = [costs[i], values[i]];
    costs[i] = costs[j];
    values[i] = values[j];
    costs[j] = cost;
    values[j] = value;
  }
  push(cost: number, value: number) {
    const { costs, values } = this;
    costs.push(cost);
    values.push(value);
    for (let i = costs.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (costs[up] <= costs[i]) break;
      this.swap(i, up);
      i = up;
    }
  }
  pop(): number | undefined {
    const { costs, values } = this;
    if (!costs.length) return undefined;
    this.swap(0, costs.length - 1);
    costs.pop();
    const top = values.pop();
    for (let i = 0; ; ) {
      let least = i;
      for (let c = 2 * i + 1; c <= 2 * i + 2; c++) if (c < costs.length && costs[c] < costs[least]) least = c;
      if (least === i) return top;
      this.swap(i, least);
      i = least;
    }
  }
}

/** Draws arrows one after another, each keeping clear of the boxes and of the arrows before it. */
export class Router {
  private readonly runs: Run[] = [];
  /** The search's notes on each state, kept between arrows. Only those stamped with this arrow's round count. */
  private notes = { best: new Float64Array(0), from: new Int32Array(0), stamp: new Int32Array(0), settled: new Int32Array(0) };
  private round = 0;
  constructor(private readonly boxes: Box[]) {}

  private room(states: number) {
    if (this.notes.best.length < states) this.notes = { best: new Float64Array(states), from: new Int32Array(states), stamp: new Int32Array(states), settled: new Int32Array(states) };
    return this.notes;
  }

  /**
   * The cheapest way from one of the exits to `end`, which it enters from the left. Every turn is a right angle. There is always one, even if it has to pass through a box.
   */
  route(exits: Exit[], end: Point): Point[] {
    const goal: Point = [end[0] - LEAST_LEAD, end[1]];
    const places = [goal, ...exits.map((e) => e.out)];
    // Only what lies between the two ends, and a little around, can be in the way.
    const reach = 160;
    const [x0, x1] = [Math.min(...places.map((p) => p[0])) - reach, Math.max(...places.map((p) => p[0])) + reach];
    const [y0, y1] = [Math.min(...places.map((p) => p[1])) - reach, Math.max(...places.map((p) => p[1])) + reach];
    const near = this.boxes.filter((b) => b.x < x1 && b.x + b.width > x0 && b.y < y1 && b.y + b.height > y0);
    const lanes = [CLEAR + 1, CLEAR + 9, CLEAR + 17];
    // The lines a run can follow: through the ends, and beside every box.
    const grid = (ends: number[], beside: number[], from: number, to: number) => {
      const all = [...new Set([...ends, ...beside.filter((v) => v >= from && v <= to)])].sort((a, b) => a - b);
      if (all.length <= CROWDED) return all;
      // On a crowded board the search would take too long, so of lines close together only one is kept.
      const keep = new Set(ends);
      let last = -Infinity;
      return all.filter((v) => {
        if (!keep.has(v) && v - last < TOUCH) return false;
        last = v;
        return true;
      });
    };
    const xs = grid([...places.map((p) => p[0]), end[0] - LEAD], near.flatMap((b) => lanes.flatMap((d) => [b.x - d, b.x + b.width + d])), x0, x1);
    const ys = grid(places.map((p) => p[1]), near.flatMap((b) => lanes.flatMap((d) => [b.y - d, b.y + b.height + d])), y0, y1);

    // Steps: right, down, left, up. A state is a crossing of the grid and the way the arrow got there.
    const steps = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
    const wayOf = (a: Point, b: Point) => (a[1] === b[1] ? (b[0] >= a[0] ? 0 : 2) : b[1] >= a[1] ? 1 : 3);
    const key = (ix: number, iy: number, way: number) => (iy * xs.length + ix) * 4 + way;
    const { best, from, stamp, settled } = this.room(xs.length * ys.length * 4);
    const round = ++this.round;
    const costOf = (k: number) => (stamp[k] === round ? best[k] : Infinity);
    const queue = new Queue();
    // No way is shorter than straight there, so steps towards the end come first in the queue. The way found is still the cheapest.
    const left = (ix: number, iy: number) => Math.abs(xs[ix] - goal[0]) + Math.abs(ys[iy] - goal[1]);
    const reached = (cost: number, at: number, ahead: number, before: number) => {
      if (cost >= costOf(at)) return;
      stamp[at] = round;
      best[at] = cost;
      from[at] = before;
      queue.push(cost + ahead, at);
    };
    // Where an arrow starts is marked with the exit it left by, below zero.
    exits.forEach((e, i) => {
      const level = e.at[1] === e.out[1];
      const cost = i * 0.1 + runCost(e.at[level ? 0 : 1], e.out[level ? 0 : 1], lineAt(level, e.at[level ? 1 : 0], [], this.runs));
      const [ix, iy] = [xs.indexOf(e.out[0]), ys.indexOf(e.out[1])];
      reached(cost, key(ix, iy, wayOf(e.at, e.out)), left(ix, iy), -1 - i);
    });
    const goalAt = key(xs.indexOf(goal[0]), ys.indexOf(goal[1]), 0);
    const rows: Line[] = [];
    const columns: Line[] = [];
    let k = queue.pop();
    for (; k !== undefined && k !== goalAt; k = queue.pop()) {
      if (settled[k] === round) continue;
      settled[k] = round;
      const here = best[k];
      const way = k % 4;
      const node = (k - way) / 4;
      const ix = node % xs.length;
      const iy = (node - ix) / xs.length;
      for (let to = 0; to < 4; to++) {
        if (to === (way + 2) % 4) continue;
        const turn = to === way ? 0 : COST.bend;
        // At the goal, turning to run right costs a bend and leaves a short last run.
        if (to === 0 && xs[ix] === goal[0] && ys[iy] === goal[1]) reached(here + turn + (way === 0 ? 0 : COST.short), goalAt, 0, k);
        const [jx, jy] = [ix + steps[to][0], iy + steps[to][1]];
        if (jx < 0 || jy < 0 || jx >= xs.length || jy >= ys.length) continue;
        const cost = steps[to][0] ? runCost(xs[ix], xs[jx], (rows[iy] ??= lineAt(true, ys[iy], near, this.runs))) : runCost(ys[iy], ys[jy], (columns[ix] ??= lineAt(false, xs[ix], near, this.runs)));
        reached(here + turn + cost, key(jx, jy, to), left(jx, jy), k);
      }
    }

    const back: Point[] = [end];
    let at = goalAt;
    for (; at >= 0; at = from[at]) back.push([xs[((at - (at % 4)) / 4) % xs.length], ys[Math.floor((at - (at % 4)) / 4 / xs.length)]]);
    back.push(exits[-1 - at].at);
    const points = straighten(back.reverse());
    points.slice(1).forEach((b, i) => this.runs.push({ a: points[i], b }));
    return points;
  }
}

/** Leave out the points an arrow passes without turning. */
function straighten(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const [a, b] = [out.at(-2), out.at(-1)];
    if (b && b[0] === p[0] && b[1] === p[1]) continue;
    if (a && b && ((a[0] === b[0] && b[0] === p[0]) || (a[1] === b[1] && b[1] === p[1]))) out.pop();
    out.push(p);
  }
  return out;
}
