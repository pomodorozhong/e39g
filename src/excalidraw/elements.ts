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
/** Excalifont, Excalidraw's hand-drawn font. */
const FONT_FAMILY = 5;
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
    roughness: 1,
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

/** Rough text width for Excalifont, for sizing boxes before Excalidraw measures it. */
export function estimateTextWidth(text: string, fontSize: number): number {
  return Math.max(...text.split("\n").map((line) => line.length), 1) * fontSize * 0.56;
}

/** Break text into lines that fit a width, at spaces where possible. */
export function wrapText(text: string, maxWidth: number, fontSize: number): string {
  const perLine = Math.max(4, Math.floor(maxWidth / (fontSize * 0.56)));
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
  const width = options.width ?? estimateTextWidth(value, fontSize);
  const height = options.height ?? textHeight(value, fontSize);
  return {
    ...base(id, "text", x, y, width, height),
    strokeColor: options.color ?? INK,
    locked: options.locked ?? false,
    text: value,
    fontSize,
    fontFamily: FONT_FAMILY,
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

export function arrow(
  id: string,
  start: { x: number; y: number; elementId: string },
  end: { x: number; y: number; elementId: string },
  customData?: Record<string, unknown>,
): ExElement {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return {
    ...base(id, "arrow", start.x, start.y, Math.abs(dx), Math.abs(dy)),
    roundness: { type: 2 },
    points: [
      [0, 0],
      [dx, dy],
    ],
    lastCommittedPoint: null,
    startBinding: { elementId: start.elementId, focus: 0, gap: 4 },
    endBinding: { elementId: end.elementId, focus: 0, gap: 4 },
    startArrowhead: null,
    endArrowhead: "arrow",
    elbowed: false,
    ...(customData ? { customData } : {}),
  };
}

export function scene(elements: ExElement[]): ExScene {
  return {
    type: "excalidraw",
    version: 2,
    source: SOURCE,
    elements: elements.map((e, i) => ({ ...e, index: fractionalIndex(i) })),
    appState: { viewBackgroundColor: "#ffffff", gridSize: 20 },
    files: {},
  };
}
