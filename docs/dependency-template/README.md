# The `dependencies` template (draft spec)

Status: a design, not built. Written on 2026-12-17 from a session that drafted a real project's task table with a throwaway prototype ([`prototype.mjs`](prototype.mjs)) and compared layouts by eye. The owner is leaning toward layout A below but hasn't confirmed it; the open questions at the end are still unanswered.

A board of tasks and what blocks what, for untangling a plan. The agent writes the board file, `e39g draft` lays it out, the person fixes arrows, owners and groups by hand, and `e39g read` reports what changed and what that means for what can start.

It differs from `kanban` in one way that drives the rest: the layout is worked out from the arrows, not stored. In kanban, the column a card sits in is the information. Here the information is the arrows, so every draft lays the board out again.

## Board file

See [`example.json`](example.json).

- **`groups`**: one or more group fields, each a list of `{ id, label }`, such as `owner` (you or agents) and `pr`.
- **`lanes`**: which group field becomes the bands, top to bottom. `e39g draft --lanes <field>` overrides it for one draft, so the same file can be drawn by owner or by PR.
- **`tasks`**: each has an `id`, `text`, and `groups` (a value for each field it belongs to; a task may have no value for a field).
  - **`status`**: `"done"`, `"doing"`, or left out for not started. There is no `"blocked"`: e39g works that out from the arrows, so it can't go stale.
  - **`blocks`**: the ids of the tasks that can't start until this one is done. Same direction as a roadmap table's "Blocks" column, so a table copies across column for column.
  - **`data`**: the person's own fields, kept and never read, as in kanban.
- **`notes`**: short words next to a task, as in kanban. Estimates fit well here.

Checks when the file is read: ids are unique, every `blocks` id and group value exists, a task can't block itself, and the arrows can't form a loop (a loop is an error that names its tasks).

## Status and colour

- **Green: can start now.** Not done, and everything blocking it is done. This includes tasks already in progress, so green always answers "what can move now".
- **Thick green outline: in progress.**
- **Red: blocked.** Something blocking it isn't done.
- **Faded grey: done.**

## Layout A: by how soon it can start (leading)

- **Columns:** Done, then Can start now, then Waits on 1 task, Waits on 2 in a row, and so on. A task's column is the longest chain of unfinished tasks in front of it. Column labels are locked text, not frames, so dragging a card left or right means nothing and `read` says so.
- **Bands:** one per value of the `lanes` field, separated by a dashed line, plus a last "No <field>" band for tasks without a value (for example "No PR").
- **Corner tag:** every other group field shows as a small tag in the card's top corner (by owner, the tag is the PR; by PR, it's the owner).
- **Order within a cell:** sorted by where the blockers sit, file order breaking ties.
- **Arrows:** elbow arrows from a card's right side to the next card's left side. Several arrows into one card enter at spread-out points. A horizontal run never crosses another card or its notes: it turns early, turns late, or runs along a channel under the cards in between.
- **Left off:** arrows out of done tasks (they no longer block anything), and arrows implied by other arrows (A → C when A → B → C exists), which are listed in a line under the board instead.

## Other layouts tried

- **B. Goal tree, top down:** the goal at the top and each task's blockers hanging under it, owner as a corner tag, done tasks with no arrows in a tray at the bottom. Reads best as a breakdown, but group boxes only fit when a group is one branch of the tree, and handovers between owners don't show as lines.
- **C. Critical path spine:** the longest chain of unfinished work straight across the middle, your tasks branching in from above and agents' from below. The most compact, but the spine changes as work finishes, and a group split by a task in the middle can't be boxed.
- **The first draft (steps):** columns by position in the chain (each task one step after its last blocker), owners as bands, implied arrows dashed. Readable, but felt off: done tasks with no arrows filled the first column and long arrows looked busy.

## What `e39g read` understands

| You do this in the editor | `e39g read` reports |
| --- | --- |
| Draw an arrow from one card to another, both ends snapped on | A new "blocks" |
| Delete an arrow | That task no longer blocks the other |
| Drag a card into another band | That group field changed; into "No <field>", it's cleared |
| Drag a card left or right | Nothing: columns come from the arrows. `read` says so, so a drag isn't silently lost |
| Change a card's colour | Grey: done. Green with an outline: in progress. Green or red without one: not started. A colour that disagrees with the arrows is reported as a mismatch, not stored |
| Change a card's words | The task was edited |
| Draw a box and type in it | A new task, in the band it's in |
| Delete a card | The task was removed, with its arrows |
| Type loose text next to a card | A note on that task |

After the changes, `read` adds what they mean: tasks that can start now and couldn't before, tasks that became blocked, arrows that became implied, split groups, and any loop the new arrows made (a loop is reported and the board file is left alone).

## Group checks

A group is **split** when a path leaves it, passes through a task outside it, and comes back in. Such a group can't finish as one batch, because something outside it sits in the middle. `draft` and `read` print it, for example: "Split: Search PR waits on Try search on ten recipes in the middle." On the real table the prototype was tried on, this was the core of the tangle: a PR's two halves waited on the owner's own review step.

## How it fits the code

- New folder `src/dependencies/` with the same parts as `src/kanban/`: `schema.ts`, `board-file.ts`, `draft.ts`, `read.ts`, and `schema/dependencies.json` generated from it.
- Reused from kanban: the element builders, the id rules (`e39g:task:<id>`; added cards named from their words plus a shape code), the colour families in `palette.ts`, and note matching.
- New: the graph work (loop check, columns, status, implied arrows, split groups, crossing sort) in one pure module with its own tests, and a multi-point elbow arrow builder in `src/excalidraw/elements.ts`. The prototype's elbow arrows (4 and 6 points, `fixedPoint` bindings on the left and right sides) survive Excalidraw's `restoreElements` and `serializeAsJSON` with every binding and point kept.
- `e39g new dependencies` writes a starter file; `e39g read` picks the template from the title element's tag.

## Open questions

1. **Layout:** confirm A, or mix in parts of B or C.
2. **Phases:** a project's phase could be another group field (shown as a corner tag), but then it can't be the columns. Is that enough?
3. **Hidden blockers:** a task that waits on something that isn't a task (such as "after the new calls are graded"). Add a `waitsOn` field drawn as a red tag, or require every blocker to be a task?
4. **One group per field:** a task has at most one value per field (one PR, one owner). A task that spans two PRs would need splitting. Is that right?
5. **Name:** `dependencies`, or something shorter such as `deps` or `blocks`?
