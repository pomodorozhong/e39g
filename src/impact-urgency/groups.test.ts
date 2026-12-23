import { expect, test } from "vitest";
import { GROUP_LOOKS, groupColors, groupOfFill, NO_GROUP_LOOK } from "./groups.js";
import { GROUP_COLORS } from "./schema.js";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test("groups without a colour get the next one no group uses", () => {
  const groups = [{ id: "a", label: "A" }, { id: "b", label: "B", color: "blue" as const }, { id: "c", label: "C" }];
  expect([...groupColors(groups).values()]).toEqual(["purple", "blue", "orange"]);
});

test("every group's own fill reads back as that group, and grey as none", () => {
  const groups = GROUP_COLORS.map((color) => ({ id: color, label: color, color }));
  for (const color of GROUP_COLORS) expect(groupOfFill(GROUP_LOOKS[color].fill, groups), color).toBe(color);
  expect(groupOfFill(NO_GROUP_LOOK.fill, groups)).toBeNull();
  expect(groupOfFill("transparent", groups)).toBeUndefined();
});

test("numbers are easy to read on every fill", () => {
  for (const { fill, ink } of [...Object.values(GROUP_LOOKS), NO_GROUP_LOOK]) expect((luminance(fill) + 0.05) / (luminance(ink) + 0.05), fill).toBeGreaterThanOrEqual(4.5);
});
