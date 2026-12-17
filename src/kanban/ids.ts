/**
 * How e39g names cards and columns that a person added, shared by `e39g read` and the editor page.
 * Kept free of Node APIs so the editor page can bundle it.
 */
import { elementIds } from "./draft.js";

/** A board id made from a card's words or a column's name, such as "fix-the-login". */
export function slug(text: string, fallback: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return s || fallback;
}

/** `base`, or `base-2`, `base-3`… if taken; the result is added to `taken`. */
export function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/** The parts of an Excalidraw element that tagging looks at. */
export interface TaggableElement {
  id: string;
  type: string;
  isDeleted?: boolean;
  name?: string | null;
  text?: string;
  originalText?: string;
  containerId?: string | null;
  customData?: Record<string, unknown>;
  version?: number;
  versionNonce?: number;
}

const SHAPES = new Set(["rectangle", "ellipse", "diamond"]);
const FRAMES = new Set(["frame", "magicframe"]);
type Tag = { kind: "card"; id: string } | { kind: "column"; id: string };

/**
 * Give each card and column a person added in the editor its board id, by writing the same
 * customData e39g's drafts carry. Once tagged, a card keeps its id when its words change or it
 * moves, so `e39g read` reports a move or an edit rather than one card removed and another added.
 * A copy of a tagged card or frame gets an id of its own. Cards whose words are still being
 * typed (`editing`) wait until they're done. Returns the updated elements, or null if none changed.
 */
export function tagNewElements<T extends TaggableElement>(elements: readonly T[], editing: ReadonlySet<string> = new Set()): T[] | null {
  const tagOf = (e: T) => {
    const t = (e.customData as { e39g?: { kind?: string; id?: unknown } } | undefined)?.e39g;
    return t && (t.kind === "card" || t.kind === "column") && typeof t.id === "string" ? { kind: t.kind, id: t.id } : undefined;
  };
  const live = elements.filter((e) => !e.isDeleted);
  const textOf = (shape: T) => {
    const t = live.find((e) => e.type === "text" && e.containerId === shape.id);
    return t && !editing.has(t.id) && !editing.has(shape.id) ? (t.originalText ?? t.text ?? "").trim() : "";
  };

  const changed = new Map<string, Tag>();
  for (const [kind, isKind, canonicalId, nameOf, fallback] of [
    ["card", (e: T) => SHAPES.has(e.type), elementIds.card, textOf, "card"],
    ["column", (e: T) => FRAMES.has(e.type), elementIds.column, (e: T) => (e.name ?? "").trim(), "column"],
  ] as const) {
    // Every id in use, even by elements deleted this session, so a new card doesn't take a deleted one's id.
    const taken = new Set(elements.flatMap((e) => (tagOf(e)?.kind === kind ? [tagOf(e)!.id] : [])));
    const claimed = new Set<string>();
    const candidates = live.filter(isKind);
    // The element e39g drew for an id keeps it first; then the first other element with that tag.
    const ordered = [...candidates.filter((e) => tagOf(e)?.kind === kind && e.id === canonicalId(tagOf(e)!.id)), ...candidates];
    for (const e of new Set(ordered)) {
      const tag = tagOf(e);
      if (tag?.kind === kind && !claimed.has(tag.id)) {
        claimed.add(tag.id);
        continue;
      }
      const name = nameOf(e);
      if (kind === "card" && !name) continue; // not a card yet, or still being typed
      changed.set(e.id, { kind, id: uniqueId(slug(name, fallback), taken) });
      claimed.add(changed.get(e.id)!.id);
    }
  }
  if (!changed.size) return null;
  return elements.map((e) => {
    const tag = changed.get(e.id);
    if (!tag) return e;
    return { ...e, customData: { ...e.customData, e39g: tag }, version: (e.version ?? 0) + 1, versionNonce: (e.versionNonce ?? 0) + 1 };
  });
}
