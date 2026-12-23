# The `impact-urgency` template

A board for deciding what comes first. Each task is a dot placed by how much it matters (up) and how soon it must happen (right). The nearer a dot is to the top right corner, the earlier it comes, and a list beside the board puts every task in that order. The agent makes a first guess, the person drags the dots, and `e39g read` reports the new scores and what they do to the order.

## Board file

See [`examples/priorities.json`](../../examples/priorities.json).

- **`tasks`**: each has an `id`, `text`, `impact` and `urgency`. Both scores run from 0 to 100, and over 50 is high.
  - **`effort`**: `"hour"`, `"day"` (the default) or `"weeks"`, drawn as the size of the dot. It never changes the order.
  - **`data`**: the person's own fields, kept and never read, as in kanban.
- **`groups`**: up to six groups of tasks, such as projects, each with an `id`, a `label` and a `color` (`blue`, `purple`, `orange`, `green`, `yellow` or `red`). A group without a colour gets the next one in that order that no group uses. A task's `group` names the one it belongs to. Left out, the board is black and grey.
- **`axes`**: plain words for the ends of each axis, at most 30 characters, such as `{ "impact": { "high": "Keeps the shop open" } }`. Left out, they are "Nice to have" to "Really matters", and "Can wait" to "Must happen now".
- **`stop`**: a line across the list after the first `after` tasks, for what there is room to do. `label` changes its words from "This week stops here". Left out, no line.
- **`notes`**: short words next to a task, or under the board.

## The drawing

- **Order:** distance from the top right corner, with impact and urgency counting equally. The higher impact wins a tie, then file order.
- **Dots:** black above the stop line and grey below it, with the task's place in the order inside. A dot, its number, its words and its notes are one group, so they move together.
- **Groups:** when the board file has groups, a dot and the circle behind its number in the list have their group's pale colour, and grey when the task has no group. The colour is as strong below the stop line as above it, so only the line shows where the week ends. The group names sit under the title. The board keeps the same shape as without groups; names that need more than one row move it down.
- **Crowded spots:** a dot that would cover another one moves to the nearest free place in its zone, and keeps its exact scores. Words go on whichever side of their dot covers least. Words can still overlap when many tasks share one spot; about 20 tasks spread over the board read well.
- **Zone words:** Do first, Schedule, Hand off and Drop, large and pale. They are advice, not the order: a big task in Schedule can come before a small one in Do first.
- **List:** locked, because it's worked out from the dots. Only its stop line can be dragged.

The order and the list are drawn by `e39g draft`, so they don't change while someone drags. `e39g read` prints the new order, and the next draft draws it.

## What `e39g read` understands

| You do this in the editor | `e39g read` reports |
| --- | --- |
| Drag a dot | New impact and urgency, and the new zone if it changed |
| Fill a dot with the colour of another group | The task's group changed. Any shade of the colour counts, and grey takes the task out of its group. On a board without groups, colours mean nothing |
| Resize a dot | The effort changed, to the nearest of the three sizes. Double-click the dot first to resize it alone; resizing it with its words can shift it, and `read` warns when that changed its scores |
| Change the words beside a dot | The task was edited |
| Copy a dot, or draw a box and type in it | A new task. The dot left in the old place stays the old task, whichever one was dragged |
| Delete a dot | The task was removed |
| Drag the stop line up or down the list | How many tasks sit above it |
| Change the words on the stop line, or delete the line | The line was reworded or removed |
| Change the words at the end of an axis | Those words changed |
| Type loose text next to a task | A note on that task |

A colour no group has, the numbers in the dots, and arrows mean nothing here, so `read` says when it leaves one out. After the changes, it prints the new order and what crossed the stop line.

## How it was picked

Eight boards were drawn with the same twelve made-up tasks, over two rounds. The first round had four frames, an open field of dots, a 4 × 4 heat grid, a target with curved bands, and a sorting desk with a tray for unplaced tasks. The user picked the dots sized by effort, pale zone words and plain axis ends from the field, and the numbers, distance order, list and stop line from the target. The second round drew those picks three ways: this one, one with the stop line also drawn as a curve on the board, and one with only numbers on the board and a colour per zone. The quiet one was picked.

Colour groups came later, from three rounds of boards. Filled, ringed and hollow dots, highlighted words, linked dots, sticky notes, cards and one-line labels were turned down. The user picked pale dots with the list in order, no stronger colour for Do first, and a board that looks the same with and without groups.
