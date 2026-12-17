/** How `e39g read` names the cards and columns a person added to a drawing. */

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

/**
 * Six lowercase letters and digits made from an Excalidraw element's id, the same every time for
 * the same element. Excalidraw gives each shape a random id that stays with it through every edit
 * and is never reused, so this code stays with the shape too.
 */
export function shapeCode(elementId: string): string {
  let hash = 0x811c9dc5; // 32-bit FNV-1a
  for (let i = 0; i < elementId.length; i++) {
    hash ^= elementId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % 36 ** 6).toString(36).padStart(6, "0");
}

/**
 * The id of a card or column a person added: its words plus its shape's code, such as
 * "buy-milk-x7k2q9". When the board file already has an id ending in that code, the shape was read
 * before, so it keeps that id even if its words changed since. A new shape gets a new code, so a
 * card added after another was deleted never takes the deleted card's id.
 */
export function addedId(words: string, fallback: string, elementId: string, previousIds: Iterable<string>, taken: Set<string>): string {
  const code = shapeCode(elementId);
  for (const id of previousIds)
    if (id.endsWith(`-${code}`) && !taken.has(id)) {
      taken.add(id);
      return id;
    }
  return uniqueId(`${slug(words, fallback)}-${code}`, taken);
}
