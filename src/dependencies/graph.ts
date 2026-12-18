// The graph work behind the dependencies template, kept pure so draft and read
// share one answer to "what blocks what": loops, status, how long each task
// waits, which arrows are implied by others, and which groups are split.

/** The parts of a task the graph needs. */
export interface GraphTask {
  id: string;
  status?: "done" | "doing";
  blocks?: string[];
  groups?: Record<string, string>;
}

/** Done; can start now (not done, and everything blocking it is done); or blocked. */
export type Readiness = "done" | "go" | "blocked";

export interface Edge {
  from: string;
  to: string;
  /**
   * True when another path already leads from `from` to `to` through unfinished tasks, so this
   * arrow adds nothing. A path through a done task doesn't count: arrows out of done tasks aren't drawn.
   */
  implied: boolean;
}

export interface Split {
  /** The group value, such as a PR's id. */
  group: string;
  /** Unfinished tasks outside the group that sit between two of its unfinished tasks, in file order. */
  outside: string[];
}

function links(tasks: readonly GraphTask[]) {
  const children = new Map<string, string[]>(tasks.map((t) => [t.id, []]));
  const parents = new Map<string, string[]>(tasks.map((t) => [t.id, []]));
  for (const t of tasks)
    for (const to of t.blocks ?? []) {
      if (!children.has(to) || to === t.id) continue;
      children.get(t.id)!.push(to);
      parents.get(to)!.push(t.id);
    }
  return { children, parents };
}

/**
 * A loop among the arrows, as the ids in it in order, or null when there is
 * none. Arrows to unknown ids are ignored; the schema reports those.
 */
export function findLoop(tasks: readonly GraphTask[]): string[] | null {
  const { children } = links(tasks);
  const state = new Map<string, "open" | "closed">();
  const path: string[] = [];
  const visit = (id: string): string[] | null => {
    state.set(id, "open");
    path.push(id);
    for (const c of children.get(id) ?? []) {
      if (state.get(c) === "open") return path.slice(path.indexOf(c));
      if (!state.has(c)) {
        const loop = visit(c);
        if (loop) return loop;
      }
    }
    path.pop();
    state.set(id, "closed");
    return null;
  };
  for (const t of tasks) {
    if (state.has(t.id)) continue;
    const loop = visit(t.id);
    if (loop) return loop;
  }
  return null;
}

export class Graph {
  readonly ids: string[];
  /** Ids in an order where every task comes after all its blockers, file order breaking ties. */
  readonly order: string[];
  readonly parents: Map<string, string[]>;
  readonly children: Map<string, string[]>;
  readonly edges: Edge[];
  private readonly byId: Map<string, GraphTask>;
  private readonly waits = new Map<string, number>();
  private readonly openReachCache = new Map<string, Set<string>>();

  /** Build the graph. The tasks must have no loop (the schema checks this). */
  constructor(tasks: readonly GraphTask[]) {
    this.ids = tasks.map((t) => t.id);
    this.byId = new Map(tasks.map((t) => [t.id, t]));
    const { children, parents } = links(tasks);
    this.children = children;
    this.parents = parents;

    const position = new Map(this.ids.map((id, i) => [id, i]));
    const waiting = new Map(this.ids.map((id) => [id, parents.get(id)!.length]));
    const ready = this.ids.filter((id) => waiting.get(id) === 0);
    this.order = [];
    while (ready.length) {
      ready.sort((a, b) => position.get(a)! - position.get(b)!);
      const id = ready.shift()!;
      this.order.push(id);
      for (const c of children.get(id)!) {
        waiting.set(c, waiting.get(c)! - 1);
        if (waiting.get(c) === 0) ready.push(c);
      }
    }
    if (this.order.length !== this.ids.length) throw new Error("The tasks block each other in a loop.");

    for (const id of this.order) {
      if (this.isDone(id)) this.waits.set(id, -1);
      else this.waits.set(id, Math.max(-1, ...parents.get(id)!.filter((p) => !this.isDone(p)).map((p) => this.waits.get(p)!)) + 1);
    }

    this.edges = tasks.flatMap((t) =>
      children.get(t.id)!.map((to) => ({ from: t.id, to, implied: this.reachable(t.id, to, true) })),
    );
  }

  isDone(id: string): boolean {
    return this.byId.get(id)?.status === "done";
  }

  isDoing(id: string): boolean {
    return this.byId.get(id)?.status === "doing";
  }

  readiness(id: string): Readiness {
    if (this.isDone(id)) return "done";
    return this.parents.get(id)!.every((p) => this.isDone(p)) ? "go" : "blocked";
  }

  /**
   * How many unfinished tasks stand in a row in front of this one: -1 when it's
   * done, 0 when it can start now, and so on. This is its column on the drawing.
   */
  wait(id: string): number {
    return this.waits.get(id)!;
  }

  /** The tasks that can start now, in file order. */
  canStart(): string[] {
    return this.ids.filter((id) => this.readiness(id) === "go");
  }

  /**
   * The arrows worth drawing: not from a done task, not into one (it sits in the Done column, left
   * of its blocker, and nothing waits on it), and not implied by others.
   */
  drawnEdges(): Edge[] {
    return this.edges.filter((e) => !e.implied && !this.isDone(e.from) && !this.isDone(e.to));
  }

  /** Arrows into a done task from one that isn't done: the task was finished before its blocker. */
  doneBeforeBlocker(): Edge[] {
    return this.edges.filter((e) => this.isDone(e.to) && !this.isDone(e.from));
  }

  /**
   * The unfinished tasks that `from` blocks, directly or through other unfinished tasks. A done task
   * blocks nothing, so a path through one doesn't count.
   */
  private reachOpen(from: string): Set<string> {
    let seen = this.openReachCache.get(from);
    if (seen) return seen;
    seen = new Set();
    const stack = [...this.children.get(from)!];
    while (stack.length) {
      const n = stack.pop()!;
      if (seen.has(n) || this.isDone(n)) continue;
      seen.add(n);
      stack.push(...this.children.get(n)!);
    }
    this.openReachCache.set(from, seen);
    return seen;
  }

  /**
   * Whether `to` can be reached from `from` through unfinished tasks only, optionally without the
   * direct arrow between them.
   */
  private reachable(from: string, to: string, skipDirect: boolean): boolean {
    const seen = new Set<string>();
    const stack = this.children.get(from)!.filter((c) => !(skipDirect && c === to));
    while (stack.length) {
      const n = stack.pop()!;
      if (n === to) return true;
      if (seen.has(n) || this.isDone(n)) continue;
      seen.add(n);
      stack.push(...this.children.get(n)!);
    }
    return false;
  }

  /**
   * The groups of a field that are split: a path leaves the group, passes
   * through tasks outside it, and comes back in, so the group can't finish
   * as one batch. Only unfinished tasks count: once the task in the middle,
   * or the group's tasks before it, are done, what's left can finish together.
   */
  splits(field: string, groupIds: readonly string[]): Split[] {
    const out: Split[] = [];
    for (const group of groupIds) {
      const members = this.ids.filter((id) => this.byId.get(id)!.groups?.[field] === group && !this.isDone(id));
      const inGroup = new Set(this.ids.filter((id) => this.byId.get(id)!.groups?.[field] === group));
      const between = new Set<string>();
      for (const m of members)
        for (const c of this.reachOpen(m))
          if (!inGroup.has(c) && members.some((other) => this.reachOpen(c).has(other))) between.add(c);
      if (between.size) out.push({ group, outside: this.ids.filter((id) => between.has(id)) });
    }
    return out;
  }
}
