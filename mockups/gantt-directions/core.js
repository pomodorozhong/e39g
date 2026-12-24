// Shared parts of the five Gantt mockups: the plan, the scheduler, the change list, the page chrome and the theme.
// A classic script (no modules) so the pages open straight from disk.
(function () {
  const DAY = 1440;
  const NIGHT_END = 7 * 60; // 00:00 to 07:00 is drawn squeezed in the time-scaled views.
  const DAY_NAMES = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
  const base = Date.UTC(2026, 11, 17); // Thu 17 Dec 2026, 00:00: minute 0.

  /** "2026-12-18T19:00" to minutes since Thu 17 Dec 00:00. */
  function toMin(s) {
    const [d, t] = s.split("T");
    const [y, mo, da] = d.split("-").map(Number);
    const [h, mi] = t.split(":").map(Number);
    return Math.round((Date.UTC(y, mo - 1, da) - base) / 60000) + h * 60 + mi;
  }
  function toIso(m) {
    const d = new Date(base + Math.floor(m / DAY) * DAY * 60000);
    const mod = ((m % DAY) + DAY) % DAY;
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(Math.floor(mod / 60))}:${p(mod % 60)}`;
  }
  const hm = (s) => s.split(":").map(Number).reduce((h, m) => h * 60 + m);
  const dayName = (m) => DAY_NAMES[Math.floor(m / DAY) % 7];
  const dayLabel = (d) => `${DAY_NAMES[d % 7]} ${17 + d}`;
  const clock = (m) => {
    const mod = ((m % DAY) + DAY) % DAY;
    return `${String(Math.floor(mod / 60)).padStart(2, "0")}:${String(mod % 60).padStart(2, "0")}`;
  };
  const when = (m) => `${dayName(m)} ${clock(m)}`;
  const parseEst = (s) => {
    const h = /(\d+)h/.exec(s), mi = /(\d+)m/.exec(s);
    return (h ? +h[1] * 60 : 0) + (mi ? +mi[1] : 0);
  };
  const fmtEst = (m) => {
    m = Math.round(m);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  };
  const shortEst = (m) => (m < 60 ? `${m}m` : m % 60 ? `${Math.floor(m / 60)}h${m % 60}` : `${m / 60}h`);
  const isWeekend = (d) => d % 7 === 2 || d % 7 === 3;

  /** The plan as plain, editable task objects (minutes for times and estimates). */
  function load(plan) {
    return plan.tasks.map((t) => ({
      id: t.id,
      step: t.step,
      text: t.text,
      owner: t.groups.owner,
      estimate: parseEst(t.estimate),
      status: t.status ?? null,
      progress: t.progress ?? 0,
      blocks: [...(t.blocks ?? [])],
      kind: t.kind ?? "task",
      filler: !!t.filler,
      split: !!t.split,
      waitsOn: [...(t.waitsOn ?? [])],
      done: t.done ? t.done.map(toMin) : null,
      notBefore: t.notBefore ? toMin(t.notBefore) : null,
      note: plan.notes.find((n) => n.near === t.id)?.text ?? null,
    }));
  }

  function windows(owner, d) {
    const c = window.PLAN.calendar[owner];
    const list = c.every ?? (isWeekend(d) ? c.weekends : c.weekdays);
    return list.map(([a, b]) => [d * DAY + hm(a), d * DAY + hm(b)]);
  }

  /** Free stretches for one worker from a time on, inside their working windows and outside what is already booked. */
  function* free(owner, from, busy) {
    for (let d = Math.floor(from / DAY); d < Math.floor(from / DAY) + 30; d++) {
      for (let [a, b] of windows(owner, d)) {
        a = Math.max(a, from);
        if (a >= b) continue;
        let cur = a;
        for (const [s, e] of busy) {
          if (e <= cur || s >= b) continue;
          if (s > cur) yield [cur, s];
          cur = Math.max(cur, e);
        }
        if (cur < b) yield [cur, b];
      }
    }
  }

  /**
   * Place every task: blockers first, the main chain before "any time" filler, each in its worker's free time.
   * "Runs on its own" work runs side by side and any time of day. Returns { at: {id: {start, end, segs}}, loop }.
   */
  function schedule(tasks, now) {
    const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
    const blockersOf = Object.fromEntries(tasks.map((t) => [t.id, []]));
    for (const t of tasks) for (const b of t.blocks) if (blockersOf[b]) blockersOf[b].push(t.id);
    const busy = { you: [], agent: [], run: null };
    const at = {};
    const left = new Set(tasks.map((t) => t.id));
    while (left.size) {
      const ready = tasks.filter((t) => left.has(t.id) && blockersOf[t.id].every((b) => !left.has(b)));
      if (!ready.length) return { at, loop: [...left] };
      ready.sort((a, b) => (a.status === "done" ? -1 : 0) - (b.status === "done" ? -1 : 0) || a.filler - b.filler);
      const t = ready[0];
      left.delete(t.id);
      if (t.status === "done" && t.done) {
        at[t.id] = { start: t.done[0], end: t.done[1], segs: [t.done] };
        continue;
      }
      const est = Math.max(now, t.notBefore ?? 0, ...blockersOf[t.id].map((b) => at[b].end));
      const dur = Math.max(5, Math.round(t.estimate * (1 - (t.progress || 0))));
      const segs = [];
      if (busy[t.owner] === null) segs.push([est, est + dur]);
      else {
        let need = dur;
        for (const [a, b] of free(t.owner, est, busy[t.owner])) {
          if (!t.split) {
            if (b - a >= dur) { segs.push([a, a + dur]); break; }
            continue;
          }
          if (b - a < Math.min(15, need)) continue;
          const take = Math.min(need, b - a);
          segs.push([a, a + take]);
          need -= take;
          if (!need) break;
        }
        busy[t.owner].push(...segs);
        busy[t.owner].sort((x, y) => x[0] - y[0]);
      }
      at[t.id] = { start: segs[0][0], end: segs[segs.length - 1][1], segs, earliest: est };
    }
    return { at, loop: null };
  }

  /** The dependencies template's colours: done, can start now (blockers done), or blocked. */
  function state(t, tasks) {
    if (t.status === "done") return "done";
    const blockers = tasks.filter((o) => o.blocks.includes(t.id));
    if (t.waitsOn.length || blockers.some((b) => b.status !== "done")) return "blocked";
    return "ready";
  }

  function wouldLoop(tasks, from, to) {
    // Adding from -> to makes a loop if to already reaches from.
    const seen = new Set();
    const walk = (id) => {
      if (id === from) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return (tasks.find((t) => t.id === id)?.blocks ?? []).some(walk);
    };
    return walk(to);
  }

  const OWNER = { you: "You", agent: "Agents", run: "Runs on its own" };

  /** What `e39g read` would print for the edits so far, plus what they mean for the finish. */
  function changes(orig, cur, now) {
    const out = [];
    const q = (t) => `"${t.text}"`;
    const o = Object.fromEntries(orig.map((t) => [t.id, t]));
    const c = Object.fromEntries(cur.map((t) => [t.id, t]));
    for (const t of cur) {
      const p = o[t.id];
      if (!p) { out.push(`Added ${q(t)} for ${OWNER[t.owner]}, ${fmtEst(t.estimate)}.`); continue; }
      if (p.text !== t.text) out.push(`Reworded ${q(p)} to ${q(t)}.`);
      if (p.owner !== t.owner) out.push(`Moved ${q(t)} from ${OWNER[p.owner]} to ${OWNER[t.owner]}.`);
      if (p.estimate !== t.estimate) out.push(`Changed the estimate of ${q(t)} from ${fmtEst(p.estimate)} to ${fmtEst(t.estimate)}.`);
      if (p.notBefore !== t.notBefore)
        out.push(t.notBefore === null ? `Unpinned ${q(t)}: it starts as soon as it can.` : `Pinned ${q(t)} to start no earlier than ${when(t.notBefore)}.`);
      if (p.status !== t.status) out.push(`Marked ${q(t)} ${t.status === "done" ? "done" : t.status === "doing" ? "in progress" : "not started"}.`);
      for (const b of t.blocks) if (!p.blocks.includes(b) && c[b]) out.push(`${q(t)} now blocks ${q(c[b])}.`);
      for (const b of p.blocks) if (!t.blocks.includes(b) && c[b]) out.push(`${q(t)} no longer blocks ${q(c[b])}.`);
    }
    for (const p of orig) if (!c[p.id]) out.push(`Removed ${q(p)}.`);
    if (out.length) {
      const goal = (list) => {
        const s = schedule(list, now);
        const g = list.find((t) => t.kind === "goal");
        return s.loop || !g ? null : s.at[g.id].end;
      };
      const before = goal(orig), after = goal(cur);
      if (before !== null && after !== null && before !== after)
        out.push(`So "Pin the picked model" now finishes ${when(after)} instead of ${when(before)}.`);
    }
    return out;
  }

  // ---------- page chrome ----------

  function theme() {
    let saved = null;
    try { saved = localStorage.getItem("e39g-gantt-theme"); } catch {}
    const apply = (v) => {
      if (v === "light" || v === "dark") document.documentElement.dataset.theme = v;
      else delete document.documentElement.dataset.theme;
      const btn = document.querySelector("#theme");
      if (btn) btn.textContent = v === "light" ? "Light" : v === "dark" ? "Dark" : "Auto theme";
    };
    apply(saved);
    const toggle = () => {
      const cur = document.documentElement.dataset.theme ?? null;
      const next = cur === null ? "light" : cur === "light" ? "dark" : null;
      try { next ? localStorage.setItem("e39g-gantt-theme", next) : localStorage.removeItem("e39g-gantt-theme"); } catch {}
      apply(next);
    };
    toggle.refresh = () => apply(document.documentElement.dataset.theme ?? null);
    return toggle;
  }

  /** Header, the idea panel and the change list around a page's board. */
  function page(info) {
    const toggle = theme();
    const header = document.createElement("header");
    header.className = "top";
    header.innerHTML = `
      <a class="back" href="index.html">All five directions</a>
      <h1><span class="num">${info.n}</span> ${info.title}</h1>
      <span class="spacer"></span>
      <button id="theme" type="button"></button>`;
    document.body.prepend(header);
    toggle.refresh();
    header.querySelector("#theme").addEventListener("click", toggle);
    const aside = document.createElement("section");
    aside.className = "idea";
    aside.innerHTML = `
      <p class="lede">${info.idea}</p>
      <div class="cols">
        <div><h2>Strengths</h2><ul>${info.strengths.map((s) => `<li>${s}</li>`).join("")}</ul></div>
        <div><h2>Trade-offs</h2><ul>${info.tradeoffs.map((s) => `<li>${s}</li>`).join("")}</ul></div>
        <div><h2>As an e39g drawing</h2><ul>${info.drawing.map((s) => `<li>${s}</li>`).join("")}</ul></div>
      </div>
      <p class="how"><b>Try it:</b> ${info.howTo}</p>`;
    header.after(aside);
    const log = document.createElement("section");
    log.className = "log";
    log.innerHTML = `<div class="log-head"><h2><code>e39g read</code> would report</h2><button type="button" id="reset">Reset the plan</button></div><ul id="changes"></ul>`;
    document.body.append(log);
    return log;
  }

  function showChanges(orig, cur, now, extra) {
    const ul = document.querySelector("#changes");
    const list = changes(orig, cur, now);
    if (extra) list.unshift(extra);
    ul.innerHTML = list.length ? list.map((s) => `<li>${esc(s)}</li>`).join("") : `<li class="none">No changes yet. Edit the plan above.</li>`;
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);

  /** Follow a pointer from pointerdown until it is let go. */
  function drag(ev, { move, end }) {
    ev.preventDefault();
    const x0 = ev.clientX, y0 = ev.clientY;
    const target = ev.currentTarget;
    target.setPointerCapture?.(ev.pointerId);
    const mv = (e) => move?.(e.clientX - x0, e.clientY - y0, e);
    const up = (e) => {
      removeEventListener("pointermove", mv);
      removeEventListener("pointerup", up);
      end?.(e.clientX - x0, e.clientY - y0, e);
    };
    addEventListener("pointermove", mv);
    addEventListener("pointerup", up);
  }

  /**
   * A time axis that draws quiet hours squeezed, so evenings and weekends get the room.
   * quiet(d) lists the [from, to] minutes of day d to squeeze; by default the night, 00:00 to 07:00.
   */
  function axis({ from, to, pxPerHour, squeeze = 0.2, quiet = () => [[0, NIGHT_END]] }) {
    const d0 = Math.floor(from / DAY), d1 = Math.ceil(to / DAY) + 1;
    const segs = []; // [startMin, endMin, px per minute, startPx]
    let px = 0;
    for (let d = d0; d <= d1; d++) {
      const q = quiet(d).map(([a, b]) => [d * DAY + a, d * DAY + b]);
      let cur = d * DAY;
      const push = (a, b, k) => { if (b > a) { segs.push([a, b, k, px]); px += (b - a) * k; } };
      for (const [a, b] of q) { push(cur, a, pxPerHour / 60); push(a, b, (pxPerHour / 60) * squeeze); cur = b; }
      push(cur, (d + 1) * DAY, pxPerHour / 60);
    }
    const raw = (m) => {
      const sg = segs.find(([a, b]) => m >= a && m < b) ?? (m < segs[0][0] ? segs[0] : segs[segs.length - 1]);
      return sg[3] + (m - sg[0]) * sg[2];
    };
    const x0 = raw(from);
    const x = (m) => raw(m) - x0;
    const inv = (p) => {
      const r = p + x0;
      const sg = segs.find(([a, b, k, s]) => r >= s && r < s + (b - a) * k) ?? (r < 0 ? segs[0] : segs[segs.length - 1]);
      return sg[0] + (r - sg[3]) / sg[2];
    };
    const quietRanges = (d) => quiet(d).map(([a, b]) => [d * DAY + a, d * DAY + b]);
    return { x, inv, width: x(to), from, to, quietRanges };
  }

  const snap = (m, step = 15) => Math.round(m / step) * step;
  const svg = (tag, attrs = {}, parent) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
    parent?.append(el);
    return el;
  };
  const html = (tag, attrs = {}, parent) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "text") el.textContent = v;
      else if (k === "html") el.innerHTML = v;
      else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
    }
    parent?.append(el);
    return el;
  };

  window.Mock = {
    DAY, NIGHT_END, OWNER, toMin, toIso, when, clock, dayName, dayLabel, fmtEst, shortEst, isWeekend,
    load, schedule, state, windows, wouldLoop, changes, page, showChanges, drag, axis, snap, svg, html, esc,
    now: () => toMin(window.PLAN.now),
  };
})();
