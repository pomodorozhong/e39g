/** The pure part of the template: which zone a task is in, and what comes first. */

type Scored = { impact: number; urgency: number };

/**
 * How far a task is from the top right corner, where impact and urgency are both 100, squared: the
 * order is the same, and whole scores give an exact number, so tasks equally far away really tie.
 */
const squaredDistance = (t: Scored) => (100 - t.impact) ** 2 + (100 - t.urgency) ** 2;

/** The tasks, nearest the corner first. The higher impact wins a tie, then file order. */
export function inOrder<T extends Scored>(tasks: readonly T[]): T[] {
  return [...tasks].sort((a, b) => squaredDistance(a) - squaredDistance(b) || b.impact - a.impact);
}

export const ZONES = { do: "Do first", schedule: "Schedule", hand: "Hand off", drop: "Drop" } as const;
export type Zone = keyof typeof ZONES;

export function zoneOf(t: Scored): Zone {
  if (t.impact > 50) return t.urgency > 50 ? "do" : "schedule";
  return t.urgency > 50 ? "hand" : "drop";
}
