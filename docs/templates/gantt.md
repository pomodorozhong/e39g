# The `gantt` template

A plan with times: who does what, how long it takes, what waits on what, and when it all finishes. The agent writes estimates and arrows, and e39g works out every start and finish from them.

It builds on [`dependencies`](dependencies.md) and uses the same words for the same things (`groups`, `status`, `blocks`). Use `dependencies` to untangle what blocks what, and `gantt` once the question is when things happen or whose hours run out first.

## Board file

See [`examples/subtitles.json`](../../examples/subtitles.json).

- **`now`**: the time the plan is made for, such as `"2026-12-18T19:00"`. Nothing unfinished is placed before it. It is stored rather than read from the clock, so the same board file always gives the same drawing. Times are local, with no time zone.
- **`view`**: `"bars"` (the default) or `"lanes"`, the two ways to draw the same plan.
- **`groups.owner`**: who does the work. A task without an owner is placed as if someone were always free for it. Other group fields are kept but not drawn.
- **`calendar`**: when each owner works, by the owner's id: `every` for the same hours each day, or `weekdays` and `weekends`. `"parallel": true` lets an owner's tasks run side by side, such as unattended runs. An owner left out works at any hour, one task at a time. Hours are the same every week: there are no days off or one-off sittings.
- **`tasks`**: each has an `id`, `text` and `estimate` (`"45m"`, `"2h"`, `"1h30m"`).
  - **`status`**: `"done"`, `"doing"`, or left out. For a task in progress, the estimate is what's left. `finished` says when a done task ended.
  - **`kind`**: `"decision"` or `"goal"`. The plan's finish is its goal's, or its last task's when it has no goal.
  - **`notBefore`**: a pin: the task starts no earlier than this.
  - **`split`**: the task can be done over several sittings. **`filler`**: "any time" work.
  - **`blocks`** and **`data`**: as in `dependencies`.
- **`notes`**: short words next to a task, or under the board.

## How times are worked out

Only pins and the times of done tasks are stored. Everything else is worked out on each draft, so a changed estimate or arrow moves whatever it should. Stored start dates were turned down: they go stale as soon as one estimate changes.

- A task starts when everything blocking it is finished, not before `now` or its pin, at the first free stretch of its owner's hours that holds it.
- Tasks take their hours in file order, those in progress first. Filler comes last, in the hours the others leave free.
- A task stays in one sitting, even if that means starting later, unless `split` is set or no stretch of its owner's hours is long enough. A sitting is at least 15 minutes, or what's left of the task.
- A done task blocks nothing, even when something before it isn't done.

This is a simple rule, not the best possible plan: moving a task up in the file gives it first pick of the hours.
