import { expect, test } from "vitest";
import { Router, type Box, type Exit, type Point } from "./route.js";

const exit = (x: number, y: number): Exit => ({ at: [x, y], out: [x + 8, y] });
/** Whether any run of an arrow passes through a box. */
const through = (points: Point[], box: Box) =>
  points.slice(1).some(([x1, y1], i) => {
    const [x0, y0] = points[i];
    return Math.max(x0, x1) > box.x && Math.min(x0, x1) < box.x + box.width && Math.max(y0, y1) > box.y && Math.min(y0, y1) < box.y + box.height;
  });
const square = (points: Point[]) => points.slice(1).every(([x, y], i) => (x === points[i][0]) !== (y === points[i][1]));

test("runs straight when nothing is in the way", () => {
  expect(new Router([]).route([exit(0, 0)], [200, 0])).toEqual([[0, 0], [200, 0]]);
});

test("goes around a box in the way, with square turns, and enters from the left", () => {
  const box = { x: 80, y: -40, width: 40, height: 80 };
  const points = new Router([box]).route([exit(0, 0)], [200, 0]);
  expect(through(points, box)).toBe(false);
  expect(square(points)).toBe(true);
  expect(points.at(-2)![1]).toBe(0);
  expect(points.at(-2)![0]).toBeLessThan(200);
});

test("turns back to enter something that starts where it left off", () => {
  const [a, b] = [{ x: 0, y: 0, width: 100, height: 24 }, { x: 100, y: 60, width: 100, height: 24 }];
  const points = new Router([a, b]).route([exit(104, 12)], [96, 72]);
  expect(through(points, a) || through(points, b)).toBe(false);
  expect(points.at(-1)).toEqual([96, 72]);
  expect(points.at(-2)![0]).toBeLessThanOrEqual(86);
});

test("keeps off an earlier arrow's line", () => {
  const router = new Router([]);
  const first = router.route([exit(0, 0)], [300, 100]);
  const second = router.route([exit(0, 10)], [300, 110]);
  const upright = (p: Point[]) => p.find((q, i) => i > 0 && q[0] === p[i - 1][0])![0];
  expect(Math.abs(upright(first) - upright(second))).toBeGreaterThanOrEqual(8);
});

test("still finds a way when walled in", () => {
  const points = new Router([{ x: 40, y: -500, width: 20, height: 1000 }]).route([exit(0, 0)], [200, 0]);
  expect(points[0]).toEqual([0, 0]);
  expect(points.at(-1)).toEqual([200, 0]);
});
