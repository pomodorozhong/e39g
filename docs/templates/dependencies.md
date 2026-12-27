# The `dependencies` template

A board of tasks and what blocks what, for untangling a plan. The agent writes the board file, `e39g draft` lays it out, the person fixes arrows, groups and status by hand, and `e39g read` reports what changed and what that means for what can start.

It differs from `kanban` in one way that drives the rest: the layout is worked out from the arrows, not stored. In kanban, the column a card sits in is the information. Here the information is the arrows, so every draft lays the board out again.

## Board file

See [`examples/launch.json`](../../examples/launch.json).

- **`groups`**: optional group fields, each a list of `{ id, label }`, such as `owner` (you or agents) and `pr`. Field names follow the same rules as ids.
- **`lanes`**: which group field becomes the bands, top to bottom. `e39g draft --lanes <field>` overrides it for one draft, so the same file can be drawn by owner or by PR. Left out, there's one band.
- **`tasks`**: each has an `id` and `text`.
  - **`groups`**: a value for each field the task belongs to, such as `{ "owner": "you", "pr": "search" }`. One value per field: a task that spans two PRs is two tasks. A task may have no value for a field.
  - **`status`**: `"done"`, `"doing"`, or left out for not started. There is no `"blocked"`: e39g works that out from the arrows, so it can't go stale.
  - **`blocks`**: the ids of the tasks that can't start until this one is done. Same direction as a roadmap table's "Blocks" column, so a table copies across column for column.
  - **`tag`**: a few words drawn in small caps just above the card, at most 40 characters. Free text: the agent picks what's most useful on this board, such as the PR when the bands are owners, the owner when the bands are PRs, a phase, or a word like "Decision" or "Overnight". Left out, the card has no tag.
  - **`data`**: the person's own fields, kept and never read, as in kanban.
- **`notes`**: short words next to a task, as in kanban. Estimates fit well here.

A blocker that isn't a task, such as "after the new calls are graded", becomes a task of its own, or a note when it's outside the plan. There is no separate field for it.

Checks when the file is read: ids are unique, every `blocks` id, group field and group value exists, `lanes` names a group field, a task can't block itself, and the arrows can't form a loop. A loop is an error that names its tasks, because a loop can't be laid out or ever finished.

## Status and colour

- **Green: can start now.** Not done, and everything blocking it is done. This includes tasks already in progress, so green always answers "what can move now".
- **Green with a dot on its top-right corner: in progress.** The dot is a small dark-green circle centred on the corner, so it never reaches the card's words, and it's grouped with the card, so dragging the card takes it along. It reads in light and dark mode alike. (A thick green outline came first, but it read as a drawing glitch rather than a status. Stripes either hid the words or looked busy, worst in dark mode. A darker or rounded card, a dashed or sketchy border, a bar on one edge, a ring, a shadow, an "IN PROGRESS" label, and a yellow or blue fill of its own were all drawn with `e39g render` and turned down.)
- **Red: blocked.** Something blocking it isn't done.
- **Faded grey: done.**

A locked legend right under the title shows a small swatch of each, with its meaning beside it, and says what the small caps above a card are.

## Layout: by how soon it can start

- **Columns:** Done, then Can start now, then Waits on 1 task, Waits on 2 in a row, and so on. A task's column is the longest chain of unfinished tasks in front of it. Column labels are locked text, not frames, so dragging a card left or right means nothing and `read` says so.
- **Bands:** one per value of the `lanes` field, separated by a dashed line, plus a last "No <field>" band for tasks without a value (for example "No PR").
- **Tags** sit just above their card, not inside it, so the card's words stay centred. A tag is grouped with its card, so dragging the card takes the tag along.
- **Order within a cell:** sorted by where the blockers sit, file order breaking ties.
- **Arrows:** elbow arrows from a card's right side to the next card's left side. Several arrows into one card enter at spread-out points. A horizontal run never crosses another card, its tag or its notes: it turns early, turns late, or runs along a channel under the cards in between.
- **Left off:** arrows out of done tasks (they no longer block anything), arrows into done tasks (the done task sits in Done, left of its blocker, so the arrow would run backwards through the cards), and arrows implied by other arrows (A → C when A → B → C exists, with B not done), which `draft` lists instead. `draft` also lists each done task whose blocker isn't done.

## Other layouts tried

These were drawn with a throwaway prototype on a real project's task table and compared by eye before layout A was picked.

- **B. Goal tree, top down:** the goal at the top and each task's blockers hanging under it, done tasks with no arrows in a tray at the bottom. Reads best as a breakdown, but group boxes only fit when a group is one branch of the tree, and handovers between owners don't show as lines.
- **C. Critical path spine:** the longest chain of unfinished work straight across the middle, your tasks branching in from above and agents' from below. The most compact, but the spine changes as work finishes, and a group split by a task in the middle can't be boxed. Its label above each card is where the `tag` came from.
- **Steps:** columns by position in the chain (each task one step after its last blocker), owners as bands, implied arrows dashed. Readable, but done tasks with no arrows filled the first column and long arrows looked busy.

## What `e39g read` understands

| You do this in the editor | `e39g read` reports |
| --- | --- |
| Draw an arrow from one card to another, both ends snapped on | A new "blocks" |
| Delete an arrow | That task no longer blocks the other |
| Drag a card into another band | That group field changed; into "No <field>", it's cleared |
| Drag a card left or right | Nothing: columns come from the arrows. `read` says so, so a drag isn't silently lost |
| Change a card's fill to grey, white or black | The task is done |
| Change a done card's fill to green or red | The task is no longer done |
| Copy a dot onto a card's corner | The task is in progress |
| Delete a card's dot | The task is no longer in progress |
| Change a card's words | The task was edited |
| Change the words above a card | The tag changed; deleting them removes it. Words longer than a tag's 40 characters are kept as a note on that task, with a warning |
| Draw a box and type in it | A new task, in the band it's in |
| Delete a card | The task was removed, with its arrows |
| Type loose text next to a card | A note on that task |

The drawing shows a tag in capitals, so a retyped tag reads back as typed, which is usually in capitals ("YOUR CALL"), while one whose letters didn't change, ignoring case, keeps its casing from the board file. Red and green are worked out from the arrows, so turning a red card green (or a green one red) doesn't change anything; `read` reports it as a mismatch instead of storing it. A dot counts for the card it sits on, whichever card it came from; on two overlapping cards, it counts for the one whose top-right corner is nearest. Grey wins: a grey card with a dot is done.

After the changes, `read` adds what they mean: tasks that can start now and couldn't before, tasks that became blocked, split groups, and any loop the new arrows made (a loop is reported and the board file is left alone).

## Group checks

A group is **split** when a path leaves it, passes through a task outside it, and comes back in. Such a group can't finish as one batch, because something outside it sits in the middle. Only unfinished tasks count: once the task in the middle, or the group's tasks before it, are done, what's left can finish together. A field named `owner` is never checked: work passing between you and the agents is the point of a plan, not a tangle. `draft` and `read` print it, for example: "Split: Search PR waits on Try search on ten recipes in the middle." On the real table the prototype was tried on, this was the core of the tangle: a PR's two halves waited on the owner's own review step.

## How it fits the code

- `src/dependencies/`: `schema.ts` (the board file format), `board-file.ts` (writing it), `graph.ts` (the pure graph work: loop check, status, columns, implied arrows, split groups), `draft.ts` and `read.ts`, with `schema/dependencies.json` generated from the schema.
- Reused from kanban: the element builders, the id rules (`e39g:task:<id>`; added cards named from their words plus a shape code), the colour families in `palette.ts`, and note matching.
- `e39g new dependencies` writes a starter file; `e39g read` picks the template from the title element's tag.
