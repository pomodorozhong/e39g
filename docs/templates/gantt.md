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

## The two views

`e39g draft` draws the board's own `view`, and `--view` picks the other for one draft. A drawing can't switch by itself, so to change the view after editing, read the drawing first, then draft again with `--force`.

- **`bars`**: one row per task in file order, with a list of tasks, owners, estimates and ends on the left. Every arrow is easy to follow, but it doesn't show who is short of time. Decisions and goals are diamonds.
- **`lanes`**: one lane per owner, white in the hours they work, with the hours left to do under their name. It shows where work waits for someone. Decisions and goals are flags on a rail above the lanes, with a pole down from the time they start. An arrow between two tasks in one lane is thin and grey, since order in a lane mostly speaks for itself; a dark arrow is work changing hands.

Both share the rest:

- **Time line:** hours that nobody short of time works and in which nothing happens are drawn narrower, so evenings and weekends get the room. "Short of time" is the owner with the fewest hours a week. An hour is 16 to 60 wide, depending on how long the plan is. The line starts at the day before `now` at the earliest, so a task finished long ago sits at its left edge.
- **At most a year** after `now`: a longer plan is refused, since it is nearly always a mistyped date and would be too big to open.
- **Colours** are the dependencies template's: green can start now, red waits on something, faded grey is done. The goal is black. Colour is status in both views, since the lanes already show who.
- **Marks:** a green dot on a bar's top-right corner means in progress, and a blue dot on its top-left corner is a pin. Each sitting of a split task is a bar of its own, grouped with the first, so they move together.
- **Arrows** go from a task's last sitting into the next task's left side. Bars can have any width and place, so arrows are routed around them one at a time (`route.ts`), shortest first, by the cheapest way: passing through a task or along another arrow costs most, then crossings, then turns, then length. On a crowded board some arrows still run close together, and one with 100 tasks or more takes a few seconds. Arrows out of done tasks and implied arrows are left off, as in dependencies.
- **`e39g check`** leaves out two things that are normal here: hour and day lines behind words, and an arrow that turns back because the next task starts the moment its blocker ends.

## How it was picked

Five clickable mockups drew the same made-up plan. The user picked the first two as two views of one template: bars with arrows, and lanes by owner. Kanban frames per sitting (no lengths or lines), a typed sheet with an hour strip (a poor fit for a drawing) and a week calendar with a column per owner (hides what waits on what, and fits about a week) were turned down. The lanes mockup hid arrows within a lane until the pointer was over a bar, which a drawing can't do, so they are thin and grey instead.
