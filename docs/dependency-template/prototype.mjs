// Throwaway prototype of drafting for the proposed dependencies template: layout A (readiness columns) with lanes from any group field.
// Usage (from the repo root, after npm run build): node docs/dependency-template/prototype.mjs . docs/dependency-template/example.json <owner or pr> <out.excalidraw>
// Lanes come from the chosen field; tasks without it go in a last "No <field>" lane.
// Every other group field shows as a tag in the card's top corner.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const [repo, input, laneBy, output] = process.argv.slice(2);
const ex = await import(pathToFileURL(join(repo, "dist/excalidraw/elements.js")).href);
const { rectangle, text, line, scene, wrapText, textHeight, FONT_SIZE, SMALL_FONT_SIZE } = ex;
const board = JSON.parse(readFileSync(input, "utf8"));

// ---------- Graph and status ----------
const tasks = board.tasks;
const byId = new Map(tasks.map((t) => [t.id, t]));
const edges = tasks.flatMap((t) => (t.blocks ?? []).map((to) => ({ from: t.id, to })));
const parents = new Map(tasks.map((t) => [t.id, []]));
const children = new Map(tasks.map((t) => [t.id, []]));
for (const e of edges) { parents.get(e.to).push(e.from); children.get(e.from).push(e.to); }
const indeg = new Map(tasks.map((t) => [t.id, parents.get(t.id).length]));
const order = []; const q = tasks.filter((t) => !indeg.get(t.id)).map((t) => t.id);
while (q.length) { const id = q.shift(); order.push(id); for (const c of children.get(id)) { indeg.set(c, indeg.get(c) - 1); if (!indeg.get(c)) q.push(c); } }
const isDone = (id) => byId.get(id).status === "done";
const state = new Map(order.map((id) => [id, isDone(id) ? "done" : parents.get(id).every(isDone) ? "go" : "blocked"]));
const reach = (from, skip) => { const seen = new Set(); const st = children.get(from).filter((c) => c !== skip); while (st.length) { const n = st.pop(); if (!seen.has(n)) { seen.add(n); st.push(...children.get(n)); } } return seen; };
for (const e of edges) e.implied = reach(e.from, e.to).has(e.to);
const dist = new Map();
for (const id of order) dist.set(id, isDone(id) ? -1 : Math.max(-1, ...parents.get(id).filter((p) => !isDone(p)).map((p) => dist.get(p))) + 1);

// ---------- Groups ----------
const fields = Object.keys(board.groups);
const label = (field, id) => board.groups[field].find((g) => g.id === id)?.label;
const NONE = "\u0000none";
const lanes = [...board.groups[laneBy].map((g) => ({ id: g.id, label: g.label }))];
if (tasks.some((t) => !t.groups[laneBy])) lanes.push({ id: NONE, label: `No ${laneBy === "pr" ? "PR" : laneBy}` });
const laneOf = (id) => byId.get(id).groups[laneBy] ?? NONE;
const tagFor = (id) => fields.filter((f) => f !== laneBy).map((f) => label(f, byId.get(id).groups[f])).filter(Boolean).join(" · ");

// ---------- Drawing ----------
const W = 220, PAD = 14, INNER = W - 2 * PAD, TAG = 20, GAP = 110;
const FILL = { done: "#e9ecef", go: "#b2f2bb", blocked: "#ffc9c9" };
const GREY = "#868e96", INK = "#1e1e1e", DOING = "#2f9e44";
const tag = (d) => ({ e39g: d });
const notesNear = new Map();
for (const n of board.notes ?? []) notesNear.set(n.near, [...(notesNear.get(n.near) ?? []), n.text]);
const wrapped = (id) => wrapText(byId.get(id).text, INNER, FONT_SIZE);
const cardH = (id) => Math.max(64, textHeight(wrapped(id), FONT_SIZE) + 2 * PAD) + (tagFor(id) ? TAG : 0);
const noteLines = (id) => (notesNear.get(id) ?? []).map((t) => ({ t, w: wrapText(t, W, SMALL_FONT_SIZE) }));
const noteH = (id) => noteLines(id).reduce((s, n) => s + textHeight(n.w, SMALL_FONT_SIZE) + 6, 0);

const cols = Math.max(...dist.values()) + 2;
const colName = (c) => (c === 0 ? "Done" : c === 1 ? "Can start now" : c === 2 ? "Waits on 1 task" : `Waits on ${c - 1} in a row`);
const colX = (c) => c * (W + GAP);
const cellKey = (c, l) => `${c}:${l}`;
const cells = new Map();
for (const id of order) { const k = cellKey(dist.get(id) + 1, laneOf(id)); cells.set(k, [...(cells.get(k) ?? []), id]); }
const LANE_PAD = 26, STACK_GAP = 22;
const laneH = lanes.map((l) => Math.max(130, ...Array.from({ length: cols }, (_, c) => (cells.get(cellKey(c, l.id)) ?? []).reduce((s, id) => s + cardH(id) + noteH(id) + STACK_GAP, 0) + 2 * LANE_PAD)));
const laneTop = laneH.map((_, i) => laneH.slice(0, i).reduce((a, b) => a + b, 0));
const left = -170, right = colX(cols - 1) + W + 30;

const els = [];
const otherFields = fields.filter((f) => f !== laneBy);
els.push(text("e39g:title", left, -170, `${board.title}, by ${laneBy === "pr" ? "PR" : laneBy}`, { fontSize: 36, customData: tag({ kind: "title", template: "dependencies" }) }));
els.push(text("e39g:legend", left, -114, `Green: can start now (thick outline: in progress)    Red: blocked    Faded: done    Card corner: ${otherFields.map((f) => (f === "pr" ? "PR" : f)).join(", ")}`, { fontSize: SMALL_FONT_SIZE, color: GREY, locked: true, customData: tag({ kind: "legend" }) }));
for (let c = 0; c < cols; c++) els.push(text(`e39g:col:${c}`, colX(c), -40, colName(c), { fontSize: SMALL_FONT_SIZE, color: c === 1 ? DOING : GREY, locked: true, customData: tag({ kind: "step-label" }) }));
lanes.forEach((l, i) => {
  if (i) els.push(line(`e39g:lane-divider:${i}`, left, laneTop[i], right - left, { color: "#343a40", dashed: true, locked: true, customData: tag({ kind: "lane-divider" }) }));
  const lw = wrapText(l.label, 140, FONT_SIZE);
  els.push(text(`e39g:lane-label:${i}`, left + 12, laneTop[i] + LANE_PAD, lw, { originalText: l.label, locked: true, color: l.id === NONE ? GREY : INK, customData: tag({ kind: "lane-label", lane: l.id === NONE ? null : l.id }) }));
});

const boxes = new Map();
lanes.forEach((l, li) => {
  for (let c = 0; c < cols; c++) {
    let y = laneTop[li] + LANE_PAD;
    for (const id of cells.get(cellKey(c, l.id)) ?? []) {
      const t = byId.get(id), st = state.get(id), h = cardH(id), x = colX(c), tg = tagFor(id);
      const box = rectangle(`e39g:task:${id}`, x, y, W, h, { fill: FILL[st], stroke: t.status === "doing" ? DOING : "transparent", customData: tag({ kind: "task", id, groups: t.groups }) });
      if (t.status === "doing") box.strokeWidth = 4;
      const lab = text(`e39g:task-text:${id}`, x + PAD, 0, wrapped(id), { containerId: box.id, width: INNER, originalText: t.text, color: st === "done" ? GREY : INK });
      lab.y = y + (h - lab.height) / 2 + (tg ? TAG / 2 : 0);
      box.boundElements = [{ type: "text", id: lab.id }];
      if (st === "done") box.opacity = lab.opacity = 60;
      els.push(box, lab);
      if (tg) els.push(text(`e39g:task-tag:${id}`, x + 10, y + 7, tg.toUpperCase(), { fontSize: 12, color: st === "done" ? "#adb5bd" : "#495057", locked: true, customData: tag({ kind: "task-tag", task: id }) }));
      boxes.set(id, box);
      let ny = y + h + 6;
      noteLines(id).forEach((n, i) => { els.push(text(`e39g:note:${id}:${i}`, x, ny, n.w, { fontSize: SMALL_FONT_SIZE, color: GREY, originalText: n.t, customData: tag({ kind: "note", near: id }) })); ny += textHeight(n.w, SMALL_FONT_SIZE) + 6; });
      y += h + noteH(id) + STACK_GAP;
    }
  }
});

// Arrows: right side out, left side in; ends spread out; no horizontal run through a card or its notes.
const drawn = edges.filter((e) => !isDone(e.from) && !e.implied);
const spread = new Map();
for (const [key, other] of [["from", "to"], ["to", "from"]]) {
  const g = new Map(); for (const e of drawn) g.set(e[key], [...(g.get(e[key]) ?? []), e]);
  for (const [, es] of g) { es.sort((a, b) => boxes.get(a[other]).y - boxes.get(b[other]).y); es.forEach((e, i) => spread.set(`${key}:${e.from}:${e.to}`, (i + 1) / (es.length + 1))); }
}
const f = (e, key) => spread.get(`${key}:${e.from}:${e.to}`);
const used = new Map();
for (const e of drawn) {
  const a = boxes.get(e.from), b = boxes.get(e.to);
  const sx = a.x + W + 4, sy = a.y + a.height * f(e, "from"), tx = b.x - 4, ty = b.y + b.height * f(e, "to");
  const k = Math.round(b.x); const n = used.get(k) ?? 0; used.set(k, n + 1);
  const others = [...boxes.entries()].filter(([id]) => id !== e.from && id !== e.to).map(([id, c]) => ({ c, extra: noteH(id) }));
  const clear = (y, x0, x1) => !others.some(({ c, extra }) => c.x < Math.max(x0, x1) && c.x + W > Math.min(x0, x1) && y > c.y - 8 && y < c.y + c.height + extra + 8);
  const late = tx - 28 - n * 14, early = sx + 28 + n * 14;
  let pts;
  if (clear(sy, sx, late)) pts = [[sx, sy], [late, sy], [late, ty], [tx, ty]];
  else if (clear(ty, early, tx)) pts = [[sx, sy], [early, sy], [early, ty], [tx, ty]];
  else { const between = others.filter(({ c }) => c.x > a.x + W && c.x < b.x); const cy = Math.max(sy, ty, ...between.map(({ c, extra }) => c.y + c.height + extra + 20)) + n * 12; pts = [[sx, sy], [early, sy], [early, cy], [late, cy], [late, ty], [tx, ty]]; }
  const rel = pts.map(([x, y]) => [x - sx, y - sy]); const xs = rel.map((p) => p[0]), ys = rel.map((p) => p[1]);
  const id = `e39g:blocks:${e.from}:${e.to}`;
  els.push({
    ...rectangle(id, sx, sy, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
    type: "arrow", backgroundColor: "transparent", strokeColor: INK, points: rel, lastCommittedPoint: null,
    startBinding: { elementId: a.id, focus: 0, gap: 4, fixedPoint: [1 + 4 / W, f(e, "from")] }, endBinding: { elementId: b.id, focus: 0, gap: 4, fixedPoint: [-4 / W, f(e, "to")] },
    startArrowhead: null, endArrowhead: "triangle", elbowed: true, fixedSegments: null, startIsSpecial: null, endIsSpecial: null,
    customData: tag({ kind: "blocks", from: e.from, to: e.to }),
  });
  a.boundElements.push({ type: "arrow", id }); b.boundElements.push({ type: "arrow", id });
}

writeFileSync(output, JSON.stringify(scene(els, "normal", { viewBackgroundColor: "#fdfcf8", currentItemBackgroundColor: FILL.go, currentItemFillStyle: "solid", currentItemRoundness: "sharp" }), null, 2) + "\n");

// What `e39g draft` would print, including the group checks.
console.log(`Wrote ${output}.`);
console.log(`Can start now: ${tasks.filter((t) => state.get(t.id) === "go").map((t) => t.text).join("; ")}`);
for (const g of board.groups.pr ?? []) {
  const inG = tasks.filter((t) => t.groups.pr === g.id).map((t) => t.id); const set = new Set(inG);
  // A group is split when a path leaves it and comes back in.
  const outside = new Set(); for (const id of inG) for (const c of reach(id)) if (!set.has(c) && inG.some((m) => reach(c).has(m))) outside.add(c);
  if (outside.size) console.log(`Split: ${g.label} waits on ${[...outside].map((id) => byId.get(id).text).join("; ")} in the middle.`);
}
