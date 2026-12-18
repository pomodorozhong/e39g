/**
 * Plain builders for the Excalidraw elements e39g draws, written to match
 * what Excalidraw 0.18 saves. Everything is derived from the element's id,
 * so drafting the same board twice gives the same file.
 */

export type ElementType = "rectangle" | "ellipse" | "diamond" | "text" | "frame" | "arrow" | "line" | "freedraw" | "image" | "embeddable" | "iframe" | "magicframe";

export interface BoundRef {
  id: string;
  type: "text" | "arrow";
}

export interface Binding {
  elementId: string;
  focus: number;
  gap: number;
}

/** The fields e39g reads or writes. Saved files hold more, which e39g keeps or ignores. */
export interface ExElement {
  id: string;
  type: ElementType | string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  frameId?: string | null;
  boundElements?: BoundRef[] | null;
  customData?: Record<string, unknown>;
  locked?: boolean;
  // text
  text?: string;
  originalText?: string;
  containerId?: string | null;
  fontSize?: number;
  // frame
  name?: string | null;
  // arrow
  startBinding?: Binding | null;
  endBinding?: Binding | null;
  points?: [number, number][];
  [key: string]: unknown;
}

export interface ExScene {
  type: "excalidraw";
  version: number;
  source: string;
  elements: ExElement[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
}

export const SOURCE = "https://github.com/pomodorozhong/e39g";
export const FONT_SIZE = 20;
export const SMALL_FONT_SIZE = 16;
export const LINE_HEIGHT = 1.25;
/**
 * The three fonts Excalidraw's font picker shows first, by the names e39g
 * uses for them, with their Excalidraw font ids and a rough average glyph
 * width (as a share of the font size) for sizing text before Excalidraw
 * measures it.
 */
export const FONTS = {
  "hand-drawn": { family: 5, width: 0.56 }, // Excalifont
  normal: { family: 6, width: 0.55 }, // Nunito
  code: { family: 8, width: 0.6 }, // Comic Shanns
} as const;
export type FontName = keyof typeof FONTS;
export const DEFAULT_FONT: FontName = "normal";
const INK = "#1e1e1e";

/** A 31-bit hash, used for Excalidraw's random seeds so output is stable. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2147483647 || 1;
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** The nth fractional index key, in the format Excalidraw uses for z-order. */
export function fractionalIndex(n: number): string {
  if (n < 62) return `a${BASE62[n]}`;
  const m = n - 62;
  if (m < 62 * 62) return `b${BASE62[Math.floor(m / 62)]}${BASE62[m % 62]}`;
  const k = m - 62 * 62;
  return `c${BASE62[Math.floor(k / 3844) % 62]}${BASE62[Math.floor(k / 62) % 62]}${BASE62[k % 62]}`;
}

function base(id: string, type: string, x: number, y: number, width: number, height: number) {
  return {
    id,
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: INK,
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 0, // "Architect": clean lines, not hand-drawn
    opacity: 100,
    groupIds: [] as string[],
    frameId: null as string | null,
    index: null as string | null,
    roundness: null as { type: number } | null,
    seed: hash(`${id}:seed`),
    version: 1,
    versionNonce: hash(`${id}:nonce`),
    isDeleted: false,
    boundElements: null as BoundRef[] | null,
    updated: 1,
    link: null,
    locked: false,
  };
}

/** How much wider than an average letter a capital is, in every font e39g uses. */
const CAPITAL_WIDTH = 1.3;

/**
 * Rough text width, for sizing boxes before Excalidraw measures it. Excalidraw keeps a text's
 * saved width, so a guess that's too small clips the text: capitals count wider than other letters.
 */
export function estimateTextWidth(text: string, fontSize: number, font: FontName = DEFAULT_FONT): number {
  const lineWidth = (line: string) => [...line].reduce((sum, ch) => sum + (/[A-Z]/.test(ch) ? CAPITAL_WIDTH : 1), 0);
  return Math.max(...text.split("\n").map(lineWidth), 1) * fontSize * FONTS[font].width;
}

/** Break text into lines that fit a width, at spaces where possible. */
export function wrapText(text: string, maxWidth: number, fontSize: number, font: FontName = DEFAULT_FONT): string {
  const perLine = Math.max(4, Math.floor(maxWidth / (fontSize * FONTS[font].width)));
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (w.length > perLine) {
        if (line) {
          out.push(line);
          line = "";
        }
        out.push(w.slice(0, perLine));
        w = w.slice(perLine);
      }
      if (!line) line = w;
      else if (line.length + 1 + w.length <= perLine) line += ` ${w}`;
      else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

export function textHeight(text: string, fontSize: number): number {
  return text.split("\n").length * fontSize * LINE_HEIGHT;
}

export function rectangle(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  options: { fill?: string; stroke?: string; rounded?: boolean; locked?: boolean; customData?: Record<string, unknown> } = {},
): ExElement {
  return {
    ...base(id, "rectangle", x, y, width, height),
    backgroundColor: options.fill ?? "transparent",
    strokeColor: options.stroke ?? INK,
    roundness: options.rounded ? { type: 3 } : null,
    locked: options.locked ?? false,
    ...(options.customData ? { customData: options.customData } : {}),
  };
}

export function text(
  id: string,
  x: number,
  y: number,
  value: string,
  options: {
    fontSize?: number;
    font?: FontName;
    containerId?: string;
    width?: number;
    height?: number;
    align?: "left" | "center";
    color?: string;
    locked?: boolean;
    originalText?: string;
    customData?: Record<string, unknown>;
  } = {},
): ExElement {
  const fontSize = options.fontSize ?? FONT_SIZE;
  const font = options.font ?? DEFAULT_FONT;
  const width = options.width ?? estimateTextWidth(value, fontSize, font);
  const height = options.height ?? textHeight(value, fontSize);
  return {
    ...base(id, "text", x, y, width, height),
    strokeColor: options.color ?? INK,
    locked: options.locked ?? false,
    text: value,
    fontSize,
    fontFamily: FONTS[font].family,
    textAlign: options.align ?? (options.containerId ? "center" : "left"),
    verticalAlign: options.containerId ? "middle" : "top",
    containerId: options.containerId ?? null,
    originalText: options.originalText ?? value,
    autoResize: true,
    lineHeight: LINE_HEIGHT,
    ...(options.customData ? { customData: options.customData } : {}),
  };
}

export function frame(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  name: string,
  customData?: Record<string, unknown>,
): ExElement {
  return { ...base(id, "frame", x, y, width, height), name, ...(customData ? { customData } : {}) };
}

/** A straight line from (x, y) across to (x + width, y). */
export function line(
  id: string,
  x: number,
  y: number,
  width: number,
  options: { color?: string; dashed?: boolean; locked?: boolean; customData?: Record<string, unknown> } = {},
): ExElement {
  return {
    ...base(id, "line", x, y, width, 0),
    strokeColor: options.color ?? INK,
    strokeWidth: 1,
    strokeStyle: options.dashed ? "dashed" : "solid",
    locked: options.locked ?? false,
    points: [
      [0, 0],
      [width, 0],
    ],
    lastCommittedPoint: null,
    startBinding: null,
    endBinding: null,
    startArrowhead: null,
    endArrowhead: null,
    ...(options.customData ? { customData: options.customData } : {}),
  };
}

type ArrowEnd = { x: number; y: number; elementId: string; fixedPoint?: [number, number] };

/**
 * An arrow bound to two elements, with a filled triangle head. Straight, or, when `underY` is given,
 * an elbow arrow that runs down from `start`, across at `underY`, and up or down into `end`.
 * Elbow ends need a `fixedPoint`: where on each element the arrow attaches, as fractions of its size.
 */
export function arrow(id: string, start: ArrowEnd, end: ArrowEnd, customData?: Record<string, unknown>, underY?: number): ExElement {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const points: [number, number][] =
    underY === undefined ? [[0, 0], [dx, dy]] : [[0, 0], [0, underY - start.y], [dx, underY - start.y], [dx, dy]];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const binding = (e: ArrowEnd) => ({ elementId: e.elementId, focus: 0, gap: 4, ...(e.fixedPoint ? { fixedPoint: e.fixedPoint } : {}) });
  return {
    ...base(id, "arrow", start.x, start.y, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
    roundness: null,
    points,
    lastCommittedPoint: null,
    startBinding: binding(start),
    endBinding: binding(end),
    startArrowhead: null,
    endArrowhead: "triangle",
    elbowed: underY !== undefined,
    ...(underY !== undefined ? { fixedSegments: null, startIsSpecial: null, endIsSpecial: null } : {}),
    ...(customData ? { customData } : {}),
  };
}

/** Where an elbow arrow attaches to an element: as fractions of its width and height, measured from its top left. */
export type ElbowEnd = { elementId: string; fixedPoint: [number, number]; gap?: number };

/**
 * An elbow arrow through the given points (absolute canvas positions, each turn a right angle),
 * bound at both ends to fixed points on two elements. Excalidraw keeps every point when it loads
 * one, so e39g can route it around cards.
 */
export function elbowArrow(
  id: string,
  points: [number, number][],
  start: ElbowEnd,
  end: ElbowEnd,
  options: { color?: string; customData?: Record<string, unknown> } = {},
): ExElement {
  const [x0, y0] = points[0];
  const rel = points.map(([x, y]) => [x - x0, y - y0] as [number, number]);
  const xs = rel.map((p) => p[0]);
  const ys = rel.map((p) => p[1]);
  const binding = (e: ElbowEnd) => ({ elementId: e.elementId, focus: 0, gap: e.gap ?? 4, fixedPoint: e.fixedPoint });
  return {
    ...base(id, "arrow", x0, y0, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
    strokeColor: options.color ?? INK,
    roundness: null,
    points: rel,
    lastCommittedPoint: null,
    startBinding: binding(start),
    endBinding: binding(end),
    startArrowhead: null,
    endArrowhead: "triangle",
    elbowed: true,
    fixedSegments: null,
    startIsSpecial: null,
    endIsSpecial: null,
    ...(options.customData ? { customData: options.customData } : {}),
  };
}

export function scene(elements: ExElement[], font: FontName = DEFAULT_FONT, appState: Record<string, unknown> = {}): ExScene {
  return {
    type: "excalidraw",
    version: 2,
    source: SOURCE,
    elements: elements.map((e, i) => ({ ...e, index: fractionalIndex(i) })),
    appState: { viewBackgroundColor: "#ffffff", gridSize: 20, currentItemFontFamily: FONTS[font].family, currentItemRoughness: 0, ...appState },
    files: {},
  };
}
