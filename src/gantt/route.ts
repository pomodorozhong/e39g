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
const COST = { through: 4000, along: 900, cross: 40, bend: 30, short: 20 } as const;

interface Run {
  a: Point;
  b: Point;
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1));

/** What a straight run costs: its length, and much more for passing through a box or lying along another arrow. */
function runCost(a: Point, b: Point, boxes: Box[], runs: Run[]): number {
  const level = a[1] === b[1];
  const [along, across] = level ? ([0, 1] as const) : ([1, 0] as const);
  let cost = Math.abs(b[along] - a[along]);
  if (!cost) return 0;
  for (const box of boxes) {
    const [p, q] = [
      [box.x, box.x + box.width],
      [box.y, box.y + box.height],
    ];
    const [lengthwise, sideways] = level ? [p, q] : [q, p];
    if (a[across] > sideways[0] - CLEAR && a[across] < sideways[1] + CLEAR && overlap(a[along], b[along], lengthwise[0] - CLEAR, lengthwise[1] + CLEAR) > 0) cost += COST.through;
  }
  for (const r of runs) {
    if ((r.a[1] === r.b[1]) === level) {
      if (Math.abs(r.a[across] - a[across]) < TOUCH && overlap(a[along], b[along], r.a[along], r.b[along]) > 0) cost += COST.along;
    } else if (overlap(a[along], b[along], r.a[along], r.a[along] + 0.01) >= 0 && overlap(r.a[across], r.b[across], a[across], a[across] + 0.01) >= 0) cost += COST.cross;
  }
  return cost;
}

/** The smallest-first queue the search takes its next step from. */
class Queue<T> {
  private items: { cost: number; value: T }[] = [];
  push(cost: number, value: T) {
    const items = this.items;
    items.push({ cost, value });
    for (let i = items.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (items[up].cost <= items[i].cost) break;
      [items[up], items[i]] = [items[i], items[up]];
      i = up;
    }
  }
  pop(): { cost: number; value: T } | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (!top || !last || !items.length) return top;
    items[0] = last;
    for (let i = 0; ; ) {
      let least = i;
      for (const c of [2 * i + 1, 2 * i + 2]) if (c < items.length && items[c].cost < items[least].cost) least = c;
      if (least === i) return top;
      [items[least], items[i]] = [items[i], items[least]];
      i = least;
    }
  }
}

/** Draws arrows one after another, each keeping clear of the boxes and of the arrows before it. */
export class Router {
  private readonly runs: Run[] = [];
  constructor(private readonly boxes: Box[]) {}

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
    const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
    const xs = sorted([...places.map((p) => p[0]), end[0] - LEAD, ...near.flatMap((b) => lanes.flatMap((d) => [b.x - d, b.x + b.width + d]))].filter((x) => x >= x0 && x <= x1));
    const ys = sorted([...places.map((p) => p[1]), ...near.flatMap((b) => lanes.flatMap((d) => [b.y - d, b.y + b.height + d]))].filter((y) => y >= y0 && y <= y1));

    // Steps: right, down, left, up. A state is a crossing of the grid and the way the arrow got there.
    const steps = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
    const wayOf = (a: Point, b: Point) => (a[1] === b[1] ? (b[0] >= a[0] ? 0 : 2) : b[1] >= a[1] ? 1 : 3);
    const key = (ix: number, iy: number, way: number) => (iy * xs.length + ix) * 4 + way;
    const best = new Map<number, { cost: number; from: number; exit: number }>();
    const queue = new Queue<number>();
    exits.forEach((e, i) => {
      const k = key(xs.indexOf(e.out[0]), ys.indexOf(e.out[1]), wayOf(e.at, e.out));
      const cost = i * 0.1 + runCost(e.at, e.out, [], this.runs);
      if (cost < (best.get(k)?.cost ?? Infinity)) {
        best.set(k, { cost, from: -1, exit: i });
        queue.push(cost, k);
      }
    });
    const goalAt = key(xs.indexOf(goal[0]), ys.indexOf(goal[1]), 0);
    let found = -1;
    const edges = new Map<number, number>();
    for (let next = queue.pop(); next; next = queue.pop()) {
      const k = next.value;
      const here = best.get(k)!;
      if (next.cost > here.cost) continue;
      if (k === goalAt) {
        found = k;
        break;
      }
      const way = k % 4;
      const [ix, iy] = [((k - way) / 4) % xs.length, Math.floor((k - way) / 4 / xs.length)];
      steps.forEach(([dx, dy], to) => {
        if (to === (way + 2) % 4) return;
        const [jx, jy] = [ix + dx, iy + dy];
        // At the goal, turning to run right costs a bend and leaves a short last run.
        const turn = to === way ? 0 : COST.bend;
        const reached = (cost: number, at: number) => {
          if (cost < (best.get(at)?.cost ?? Infinity)) {
            best.set(at, { cost, from: k, exit: here.exit });
            queue.push(cost, at);
          }
        };
        if (to === 0 && xs[ix] === goal[0] && ys[iy] === goal[1]) reached(here.cost + turn + (way === 0 ? 0 : COST.short), goalAt);
        if (jx < 0 || jy < 0 || jx >= xs.length || jy >= ys.length) return;
        const edge = key(Math.min(ix, jx), Math.min(iy, jy), dx ? 0 : 1);
        let cost = edges.get(edge);
        if (cost === undefined) edges.set(edge, (cost = runCost([xs[ix], ys[iy]], [xs[jx], ys[jy]], near, this.runs)));
        reached(here.cost + turn + cost, key(jx, jy, to));
      });
    }

    const back: Point[] = [end];
    for (let k = found; k !== -1; k = best.get(k)!.from) back.push([xs[((k - (k % 4)) / 4) % xs.length], ys[Math.floor((k - (k % 4)) / 4 / xs.length)]]);
    back.push(exits[best.get(found)!.exit].at);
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
