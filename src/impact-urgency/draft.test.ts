import { describe, expect, test } from "vitest";
import type { ExElement, ExScene } from "../excalidraw/elements.js";
import { describeBoard, draftImpactUrgency, elementIds, FILLS, LAYOUT, RADIUS } from "./draft.js";
import { groupedBoard, sampleBoard } from "./fixtures.js";
import { GROUP_LOOKS, NO_GROUP_LOOK } from "./groups.js";
import { readImpactUrgency } from "./read.js";
import { parseImpactUrgencyBoard } from "./schema.js";

const find = (scene: ExScene, id: string): ExElement => {
  const el = scene.elements.find((e) => e.id === id);
  if (!el) throw new Error(`No element ${id}`);
  return el;
};
const middleOf = (e: ExElement) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });

describe("draftImpactUrgency", () => {
  const scene = draftImpactUrgency(sampleBoard());

  test("gives the same file every time, with a different id for each element", () => {
    expect(JSON.stringify(draftImpactUrgency(sampleBoard()))).toBe(JSON.stringify(scene));
    expect(new Set(scene.elements.map((e) => e.id)).size).toBe(scene.elements.length);
  });

  test("puts a dot's centre on its scores, and sizes it by effort", () => {
    const oven = find(scene, elementIds.task("oven"));
    expect(middleOf(oven).x).toBeCloseTo(LAYOUT.x + 0.78 * LAYOUT.width);
    expect(middleOf(oven).y).toBeCloseTo(LAYOUT.y + 0.18 * LAYOUT.height);
    expect(oven.width).toBe(2 * RADIUS.day);
    expect(find(scene, elementIds.task("hire")).width).toBe(2 * RADIUS.weeks);
  });

  test("numbers dots and list rows in order, black above the stop line and grey below", () => {
    expect(["permit", "oven", "invoices", "hire", "reviews"].map((id) => find(scene, elementIds.taskNumber(id)).text)).toEqual(["1", "2", "3", "4", "5"]);
    expect(find(scene, elementIds.task("hire")).backgroundColor).toBe(FILLS.above);
    expect(find(scene, elementIds.task("reviews")).backgroundColor).toBe(FILLS.below);
    const stop = find(scene, elementIds.stop).y;
    expect(find(scene, elementIds.listNumber("hire")).y).toBeLessThan(stop);
    expect(find(scene, elementIds.listNumber("reviews")).y).toBeGreaterThan(stop);
  });

  test("groups a dot with its number, words and notes, and locks what isn't for editing", () => {
    const group = scene.elements.filter((e) => (e.groupIds as string[]).includes(elementIds.taskGroup("permit")));
    expect(group.map((e) => e.text)).toEqual([undefined, "1", "Renew the food\npermit", "Closes on Friday"]);
    expect(group.every((e) => !e.locked)).toBe(true);
    for (const id of [elementIds.zone("do"), elementIds.middle("impact"), elementIds.axis("urgency"), elementIds.listText("permit")]) expect(find(scene, id).locked, id).toBe(true);
    for (const id of [elementIds.stop, elementIds.stopLabel, elementIds.axisEnd("impact", "low")]) expect(find(scene, id).locked, id).toBe(false);
  });

  test("moves tasks with the same scores apart, within their zone, and still reads their exact scores back", () => {
    const board = parseImpactUrgencyBoard({
      template: "impact-urgency",
      title: "Same spot",
      tasks: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, text: `Task ${i}`, impact: 52, urgency: 52, effort: "weeks" })),
    });
    const drawing = draftImpactUrgency(board);
    const dots = board.tasks.map((t) => middleOf(find(drawing, elementIds.task(t.id))));
    dots.forEach((a, i) => {
      expect(a.x).toBeGreaterThan(LAYOUT.x + LAYOUT.width / 2);
      expect(a.y).toBeLessThan(LAYOUT.y + LAYOUT.height / 2);
      for (const b of dots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(2 * RADIUS.weeks);
    });
    expect(readImpactUrgency(drawing, board)).toMatchObject({ board, changes: [], warnings: [] });
  });

  test("without a stop line, every dot is black and the list has no line", () => {
    const { stop: _, ...board } = sampleBoard();
    const drawing = draftImpactUrgency(board);
    expect(find(drawing, elementIds.task("sign")).backgroundColor).toBe(FILLS.above);
    expect(drawing.elements.some((e) => e.id === elementIds.stop)).toBe(false);
  });
});

describe("with groups", () => {
  const scene = draftImpactUrgency(groupedBoard());

  test("dots and list rows take their group's colour on both sides of the stop line, and grey without a group", () => {
    const fills = (id: string) => [elementIds.task(id), elementIds.listDot(id)].map((e) => find(scene, e).backgroundColor);
    for (const id of ["permit", "sign"]) expect(fills(id), id).toEqual([GROUP_LOOKS.blue.fill, GROUP_LOOKS.blue.fill]);
    for (const id of ["invoices", "menu"]) expect(fills(id), id).toEqual([GROUP_LOOKS.green.fill, GROUP_LOOKS.green.fill]);
    expect(fills("hire")).toEqual([NO_GROUP_LOOK.fill, NO_GROUP_LOOK.fill]);
    expect(find(scene, elementIds.taskText("sign")).strokeColor).toBe(find(scene, elementIds.taskText("permit")).strokeColor);
    expect(find(scene, elementIds.groupLabel("shop"))).toMatchObject({ text: "Shop", strokeColor: GROUP_LOOKS.blue.ink, locked: true });
  });

  test("the board keeps the shape it has without groups", () => {
    const shape = (s: ExScene) => s.elements.filter((e) => !/:(group-dot|group-label|list-dot|list-number):/.test(e.id)).map(({ id, x, y, width, height, text }) => ({ id, x, y, width, height, text }));
    expect(shape(scene)).toEqual(shape(draftImpactUrgency(sampleBoard())));
  });

  test("group names too long for one row move the board down, not onto each other or the board", () => {
    const groups = Array.from({ length: 6 }, (_, i) => ({ id: `g${i}`, label: `A group with quite a long name ${i}` }));
    const board = { ...sampleBoard(), groups };
    const drawing = draftImpactUrgency(board);
    const dots = groups.map((g) => find(drawing, elementIds.groupDot(g.id)));
    const top = find(drawing, elementIds.middle("urgency")).y;
    expect(top).toBeGreaterThan(LAYOUT.y);
    expect(new Set(dots.map((d) => `${d.x},${d.y}`)).size).toBe(6);
    expect(Math.max(...dots.map((d) => d.y + d.height))).toBeLessThan(top - 16);
    expect(readImpactUrgency(drawing, board)).toMatchObject({ board, changes: [], warnings: [] });
  });
});

test("describeBoard names what is above the stop line, or the first three", () => {
  const { stop, ...rest } = sampleBoard();
  expect(describeBoard({ ...rest, stop })).toEqual(['Above "This week stops here": Renew the food permit, Fix the cracked oven door, Chase two late invoices, Hire a second baker']);
  expect(describeBoard(rest)).toEqual(["First in order: Renew the food permit, Fix the cracked oven door, Chase two late invoices"]);
  expect(describeBoard({ ...rest, tasks: [] })).toEqual([]);
});
