---
name: drafting-excalidraw-boards
description: Draft a board as an Excalidraw drawing with the e39g CLI, let the user rearrange it by hand, then read their edits back as structured changes. Use when the user wants to sort, plan, or reorganize items visually, such as a kanban board, a weekly plan, what blocks what in a plan, when a plan's tasks happen and who does them (a Gantt chart or timeline), or what to do first by impact and urgency, and correct an agent's draft by dragging things around, or when they mention e39g or ask what they changed on an e39g board. Not for drawings made only to look at, and not for editing an .excalidraw file's JSON by hand.
---

# Draft an Excalidraw board with e39g

e39g keeps two files side by side:

- **The board file** (`<name>.json`): the board's content in a small, strict format. You write it, and `e39g read` rewrites it after the user's edits. It is the only file you read or write.
- **The drawing** (`<name>.excalidraw`): the same content as an Excalidraw drawing. `e39g draft` makes it, and the user edits it. Never read or edit its JSON yourself: it is noisy, and `e39g read` already turns it into exact changes.

## Requirements

Node.js 22 or later, and the e39g CLI: this skill needs e39g 0.5.0 or later. This skill ships inside the e39g repository, so the CLI is usually right next to it. Before step 1, find it:

1. Run `realpath "<this skill's folder>/../.."`. The skill folder is often a link, and `realpath` follows it to the e39g checkout it came from. If that folder has a `package.json` whose `name` is `e39g`, it's the checkout:
   - If it has `dist/bin.js`, run e39g as `node <checkout>/dist/bin.js` everywhere this skill says `e39g`.
   - If it has no `dist/`, it was never built. Ask the user before running `npm ci` in it, which installs its packages and builds `dist/`.
2. Otherwise, such as when the skill was copied on its own, use the `e39g` command on PATH. If it isn't found, show the user these commands and ask before running them, since they clone a repo and install a global command. Stop until it's installed.

   ```sh
   git clone https://github.com/pomodorozhong/e39g.git
   cd e39g
   npm ci                # also builds dist/
   npm install -g .      # puts the e39g command on PATH
   ```

   Don't install it from `github:pomodorozhong/e39g` with npm: npm skips the build step for global installs from git, so the command is broken.

Then run `e39g --version`. If it prints an older version than this skill needs, or fails with `Unknown command "--version"`, the CLI is older than this skill and may lack what the steps below use. Tell the user, and ask before updating it: in the checkout from step 1, run `git pull && npm ci`. For an `e39g` on PATH, `realpath "$(command -v e39g)"` shows the file it runs; if that's `<checkout>/dist/bin.js` in an e39g checkout, run the same there. Otherwise, ask the user how they installed e39g.

## 1. Write the board file

Pick the template:

- **`kanban`**: cards in columns and lanes, such as a week plan or a backlog. The column a card sits in is the information.
- **`dependencies`**: tasks and what blocks what, to untangle a plan's order. The arrows are the information, and e39g lays the board out from them. See [Dependencies boards](#dependencies-boards) below.
- **`impact-urgency`**: tasks placed by how much they matter and how soon they must happen, to decide what comes first. Where a dot sits is the information. See [Impact and urgency boards](#impact-and-urgency-boards) below.
- **`gantt`**: tasks with estimates, owners and arrows, to see when a plan finishes and who runs out of hours. Use `dependencies` instead while the question is only what blocks what. See [Gantt boards](#gantt-boards) below.

Start from `e39g new <template> <name>.json`, or write the file directly. `e39g schema <template>` prints the full format; the short version for kanban:

```json
{
  "$schema": "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/kanban.json",
  "template": "kanban",
  "title": "Week 51",
  "columns": [{ "id": "mon", "label": "Mon" }, { "id": "tue", "label": "Tue" }],
  "lanes": [{ "id": "web", "label": "Web app" }],
  "cards": [{ "id": "fix-viewer", "column": "mon", "lane": "web", "text": "Fix the board viewer", "data": { "issue": 12 } }],
  "links": [{ "from": "fix-viewer", "to": "other-card", "label": "waits on" }],
  "notes": [{ "text": "Ask about the deadline", "near": "fix-viewer" }]
}
```

- Ids are short and stable, made of letters, digits, `-` and `_`. They are how e39g tells cards apart, so never reuse one for a different thing.
- Lanes are optional. With lanes, every card needs a `lane`; without them, no card has one.
- Within one column and lane, cards are drawn top to bottom in file order, so put the most important first.
- Put anything your workflow needs to act on later, such as an issue number or a source file, in `data`. e39g keeps it on the card through every edit and never reads it.
- Keep card text short: a few words the user can scan.
- Leave `color` out, so cards are grey, unless a card must stand out: `"red"` for high priority or urgent, and `"orange"`, `"yellow"`, `"green"`, `"blue"` or `"purple"` only for a meaning the user agreed on. If most cards are coloured, none stand out.
- Leave out `font` unless the user asks for one: the default is `"normal"`, and `"hand-drawn"` and `"code"` are the others.

### Dependencies boards

```json
{
  "$schema": "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/dependencies.json",
  "template": "dependencies",
  "title": "Recipe app launch",
  "groups": {
    "owner": [{ "id": "you", "label": "You" }, { "id": "agent", "label": "Agents" }],
    "pr": [{ "id": "search", "label": "Search PR" }]
  },
  "lanes": "owner",
  "tasks": [
    { "id": "index", "groups": { "owner": "agent", "pr": "search" }, "text": "Index the recipes", "status": "doing", "blocks": ["try"], "tag": "Search PR" },
    { "id": "try", "groups": { "owner": "you" }, "text": "Try search on ten recipes", "tag": "Decision" }
  ],
  "notes": [{ "near": "try", "text": "20 min" }]
}
```

- `blocks` lists the tasks that can't start until this one is done. `status` is `"done"`, `"doing"`, or left out for not started. Never store "blocked": e39g works it out from the arrows.
- `groups` holds group fields such as owner and PR, and `lanes` names the one drawn as bands. A task has one value per field; a task that spans two PRs is two tasks. `e39g draft --lanes pr` draws the same file by PR for one draft.
- `tag` puts a few words (at most 40 characters) in small caps above the card. You choose what helps most on this board, such as the PR when the bands are owners, the owner when the bands are PRs, or a word like "Decision" or "Overnight". Leave it out when nothing helps.
- A blocker that isn't a task, such as "after the calls are graded", becomes a task, or a note if it's outside the plan.
- Put estimates in `notes`. Put anything long, such as "done when", in `data`.
- `e39g draft` prints what can start now, groups split by a task outside them, and arrows it left off because other arrows already imply them. Pass that on to the user: a split PR is often the knot they need to untangle.

### Impact and urgency boards

```json
{
  "$schema": "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/impact-urgency.json",
  "template": "impact-urgency",
  "title": "Bakery, week 12",
  "axes": { "impact": { "low": "Nice to have", "high": "Keeps the shop open" }, "urgency": { "low": "Can wait for months", "high": "Must happen today" } },
  "tasks": [
    { "id": "permit", "text": "Renew the food permit", "impact": 95, "urgency": 92, "effort": "hour" },
    { "id": "hire", "text": "Hire a second baker", "impact": 88, "urgency": 48, "effort": "weeks" }
  ],
  "stop": { "after": 1 },
  "notes": [{ "near": "permit", "text": "Closes on Friday" }]
}
```

- `impact` and `urgency` run from 0 to 100, and over 50 is high. They are your first guess for the user to correct, so spread the tasks out: scores that are all 70 to 90 decide nothing.
- The order is the distance from the top right corner, with both scores counting equally. e39g works it out, so never store a rank.
- `axes` says what the ends mean on this board. Use words that settle an argument, such as "Keeps the shop open", at most 30 characters.
- `effort` is `"hour"`, `"day"` (the default) or `"weeks"`. It sets the dot's size, not the order.
- `groups` colours the dots by something the user wants to tell apart, such as the project: `"groups": [{ "id": "shop", "label": "Shop" }]`, then `"group": "shop"` on each of its tasks. At most six. Leave out `color` and e39g picks one for each. Leave `groups` out when nothing needs telling apart: the board is then black and grey.
- `stop.after` is how many tasks there is room for. Leave `stop` out if the user hasn't said, or set a guess and say it's one. `stop.label` changes the words from "This week stops here".
- Keep it to about 20 tasks. With more, words overlap where tasks share a spot.

### Gantt boards

```json
{
  "$schema": "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/gantt.json",
  "template": "gantt",
  "title": "Open the bakery",
  "view": "bars",
  "now": "2026-12-18T19:00",
  "groups": { "owner": [{ "id": "you", "label": "You" }, { "id": "agent", "label": "Agents" }, { "id": "run", "label": "Runs on its own" }] },
  "calendar": {
    "you": { "weekdays": [["19:00", "22:00"]], "weekends": [["10:00", "18:00"]] },
    "agent": { "every": [["08:00", "24:00"]] },
    "run": { "every": [["00:00", "24:00"]], "parallel": true }
  },
  "tasks": [
    { "id": "menu", "groups": { "owner": "you" }, "text": "Write the menu", "estimate": "45m", "blocks": ["print"] },
    { "id": "print", "groups": { "owner": "agent" }, "text": "Print the menu", "estimate": "1h30m", "blocks": ["pick"] },
    { "id": "pick", "groups": { "owner": "you" }, "text": "Pick the paper", "estimate": "10m", "kind": "decision", "blocks": ["open"] },
    { "id": "open", "groups": { "owner": "you" }, "text": "Open the doors", "estimate": "30m", "kind": "goal" }
  ]
}
```

- Never work out or store start dates. e39g places every task from `now`, the estimates, the arrows and each owner's hours. To hold a task back, set `notBefore`; the user's drags set it too.
- Set `now` to the current local time, and update it before every new draft, along with `status`. For a task in progress, `estimate` is what's left.
- Ask the user for their hours in a week if you don't know them: they decide the dates more than the estimates do. `calendar` repeats every week and has no days off. Leave an owner out of it only if they can work at any hour. Without `"parallel": true`, an owner does one task at a time.
- Tasks take their owner's hours in file order, so put the most important first. `"filler": true` marks work for any free hour, and `"split": true` allows several sittings.
- `kind` is `"decision"` for a choice the user makes, or `"goal"` for what the plan is for. Mark one goal, so e39g can say when it's reached.
- `status` and `blocks` work as in dependencies boards.
- `view` is `"bars"`, a row per task, best for following what waits on what, or `"lanes"`, a lane per owner, best for seeing whose hours are short. `e39g draft --view lanes` draws the other one for one draft. Switching throws away edits that weren't read, so read first.
- `e39g draft` prints when the plan finishes and what can start now. Tell the user both.

## 2. Draft the drawing and hand it over

1. Run `e39g draft <name>.json`. It writes `<name>.excalidraw` next to it, and refuses to draw over an existing drawing because the user may have edited it. If one exists, run step 3 on it first. Use `--force` only when the user says to throw their edits away.
2. Check the drawing before handing it over. Run `e39g check <name>.excalidraw`, which lists problems such as words that don't fit or an arrow through a card, then run `e39g render <name>.excalidraw` and look at the PNG it writes. It is drawn by Excalidraw itself, so it shows what the user will see, including what the check can't judge, such as a board too wide to read. Fix problems in the board file, such as by shortening words or reordering cards, and draft again. The check's messages suggest edits to the drawing; don't make those, since the next draft would lose them. If a problem can't be fixed from the board file, tell the user about it. Don't judge a drawing from its JSON or from a picture you made another way. If they say they found no browser, say so and skip this check.
3. Ask the user to run `e39g open <name>.excalidraw`, written the way you run e39g: if that's `node <checkout>/dist/bin.js`, give them `node <checkout>/dist/bin.js open <name>.excalidraw` with the real path, since `e39g` may not be on their PATH. Or run it yourself in the background if they ask. It opens a local editor that saves to the file as they go. They can also open the file in excalidraw.com or another Excalidraw editor and save it back to the same path.
4. Tell them, in a line or two, what the drawing understands. For kanban:
   - Drag cards between columns and lanes, and up or down to reorder them.
   - Add a card by drawing a box and typing in it; delete one by deleting its box.
   - Draw an arrow from one card to another, snapping both ends on, to add a link.
   - Change a card's fill colour, such as red for high priority.
   - Type loose text next to a card to leave a note on it, such as why it moved.

   For dependencies:
   - Draw an arrow from one card to another, snapping both ends on, to add a blocker; delete an arrow to remove one.
   - Drag a card into another band to change its owner (or PR). Dragging left or right means nothing: columns come from the arrows.
   - Fill a card grey to mark it done. Delete the dot on a card's corner to mark it no longer in progress, or copy a dot onto another card to mark that one in progress.
   - Edit the words on or above a card; add a task by drawing a box and typing in it; delete a card to remove a task.
   - Type loose text next to a card to leave a note on it.

   For impact and urgency:
   - Drag a dot to change its impact (up) and urgency (right). To change its effort, double-click it and resize it.
   - On a board with groups, fill a dot with another group's colour to change its group, or grey to take it out.
   - Drag the red stop line up or down the list to change how much fits.
   - Copy a dot and change its words, or draw a box and type in it, to add a task; delete a dot to remove one.
   - Edit the words beside a dot, at the ends of the axes, or on the stop line.
   - Type loose text next to a dot to leave a note on it.
   - The numbers and the list don't change while they drag. They're drawn again on the next draft.

   For a gantt board:
   - Drag a bar right to say it can't start earlier than there; delete its blue dot to undo that. Resize a bar to change its estimate. If the bar is in a group, double-click it first to resize it alone.
   - Draw an arrow from one task to another, snapping both ends on, to add a blocker; delete an arrow to remove one.
   - In lanes, drag a bar into another lane to change who does it.
   - Fill a bar grey to mark it done. Delete the green dot on a bar's corner to mark it no longer in progress, or copy one onto another bar to mark that one in progress.
   - Edit a task's words; draw a box and type in it to add a task; delete a bar to remove one.
   - Type loose text next to a task to leave a note on it.
   - The other bars don't move while they drag. They're placed again on the next draft.
5. Wait until they say they're done.

## 3. Read the edits back

Run `e39g read <name>.excalidraw`. It compares the drawing with the board file, prints one line per change, then rewrites the board file. Add `--json` for structured output, or `--dry-run` to look without rewriting the file.

- For a dependencies board, `read` also prints "What this means": tasks that can start now and couldn't before, tasks now blocked, and split groups. It warns about a red or green that disagrees with the arrows (the colour isn't stored) and about cards dragged sideways. If the new arrows form a loop, it names the tasks and leaves the board file alone: ask the user which arrow to delete.
- For an impact and urgency board, `read` also prints the new order and which tasks crossed the stop line. Tell the user both, since the drawing still shows the old numbers, and offer to draft it again.
- For a gantt board, `read` also prints when the plan now finishes, what can start now, and what became blocked. It warns when a dropped task will really start later than where it was dropped, or can't start earlier. If they wanted it earlier, move it up in the board file, since earlier tasks get their owner's hours first, or ask what should give way. A loop is refused, as for dependencies. The drawing still shows the old times, so offer to draft it again. Don't change tasks or arrows in the board file between a draft and the read: the drawing wins, so the read would undo them.
- Treat the change list as what the user did. Notes next to a card are often their reason: read them with the changes.
- Read every warning. A warning means e39g had to guess, such as a card dropped between two columns or an arrow with a loose end. Ask the user about each guess that matters before acting on it.
- Cards the user added get ids made from their words plus a code from their shape, such as `buy-milk-x7k2q9`, and keep those ids if the user rewords them later. Don't rename these ids in the board file: the code is how `e39g read` finds the card again. They have no `data`: fill it in the board file if your workflow needs it, and e39g keeps it from then on.

## 4. Confirm, then act

Before you change anything outside the board file, such as notes, issues, or plans, tell the user in plain words what you think they meant and what you will do. For example: "You moved the release notes to Thursday and noted it waits on the review, so I'll mark it blocked." Act once they confirm.

For another round, change the board file, then run `e39g draft <name>.json --force`. Only do this right after a read, so no edits are lost.
