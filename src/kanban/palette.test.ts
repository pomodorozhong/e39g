import { expect, test } from "vitest";
import { CARD_FILLS } from "./draft.js";
import { cardColorOf } from "./palette.js";
import { CARD_COLORS } from "./schema.js";

test("each card fill reads as its own colour", () => {
  for (const color of CARD_COLORS) expect(cardColorOf(CARD_FILLS[color])).toBe(color);
});

test("stronger shades from Excalidraw's colour picker read as their family, not the nearest pale fill", () => {
  for (const red of ["#ff8787", "#fa5252", "#e03131"]) expect(cardColorOf(red)).toBe("red");
  for (const orange of ["#ffa94d", "#fd7e14"]) expect(cardColorOf(orange)).toBe("orange");
  for (const grey of ["#868e96", "#343a40", "#1e1e1e", "#ffffff"]) expect(cardColorOf(grey)).toBe("grey");
  expect(cardColorOf("#f08c00")).toBe("yellow");
  expect(cardColorOf("#1971c2")).toBe("blue");
  expect(cardColorOf("#2f9e44")).toBe("green");
  expect(cardColorOf("#6741d9")).toBe("purple");
});

test("a fill outside the palette reads as the nearest shade's colour", () => {
  expect(cardColorOf("#d00000")).toBe("red");
  expect(cardColorOf("#FFC9C9")).toBe("red");
  expect(cardColorOf("#fc9")).toBe("orange");
});

test("no fill, or one that isn't a hex colour, is grey", () => {
  for (const fill of ["transparent", undefined, "", "red"]) expect(cardColorOf(fill)).toBe("grey");
});
