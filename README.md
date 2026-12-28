# e39g

**e**xcalidraw but made for agent assisted thinkin**g**: 39 letters between the e and the g.

An agent drafts a board, you rearrange it by hand in Excalidraw, and the agent reads back exactly what you changed. Planning is the first use, but the same loop works for anything you sort, group, or connect.

```text
agent writes week.json  →  e39g draft  →  week.excalidraw
                                              ↓ you drag, add and delete in the editor
agent reads week.json   ←  e39g read   ←  week.excalidraw
```

- **The board file** (`week.json`) holds the board's content in a small, strict format that an agent reads and writes easily.
- **The drawing** (`week.excalidraw`) is that content as an ordinary Excalidraw drawing. You edit it in e39g's local editor or any Excalidraw editor.

e39g stores what each element means on the element itself, in Excalidraw's `customData` field, and draws each column as an Excalidraw frame. So when you drag a card to another column, `e39g read` knows which card moved and where to, without guessing from coordinates.

## Install

e39g isn't on npm yet, so you install it from a clone. It needs Node.js 22 or later.

```sh
git clone https://github.com/pomodorozhong/e39g.git
cd e39g
npm ci                # installs packages and builds dist/
```

Then do whichever of these you need, from the clone:

- **Use it through Claude Code:** link the skill (see [For agents](#for-agents)). The skill runs the CLI from this clone, so this is all an agent needs.

  ```sh
  ln -s "$PWD/skills/drafting-excalidraw-boards" ~/.claude/skills/
  ```

- **Optional, use it through Codex too:** link the same folder into Codex's skills folder.

  ```sh
  ln -s "$PWD/skills/drafting-excalidraw-boards" ~/.agents/skills/
  ```

- **Optional, type `e39g` yourself:** put the command on your PATH. It links to this clone, so it updates with it. The examples below use it; without it, run `node <clone>/dist/bin.js` instead.

  ```sh
  npm install -g .
  ```

To update, run `git pull && npm ci` in the clone. The links and the command pick up the new version, but only after `npm ci` rebuilds `dist/`. (`npm install -g github:pomodorozhong/e39g` doesn't work: npm skips the build step for global installs from git.)

## Quick start

```sh
e39g new kanban week.json     # a starter board file (or: dependencies, impact-urgency or gantt)
e39g draft week.json          # writes week.excalidraw
e39g open week.excalidraw     # edit it in your browser; it saves as you go
e39g read week.excalidraw     # lists your changes and rewrites week.json
e39g check week.excalidraw    # lists words that don't fit, arrows through cards, and the like
e39g render week.excalidraw   # writes week.png, drawn the way Excalidraw draws it
```

`e39g read` prints something like:

```text
Changes:
- Moved "Clean the old flat" from Tue / Home to Wed / Home.
- Added "Buy tape" in Tue / Work.
- Added the note "Needs a ladder" next to "Clean the old flat".

Wrote week.json.
```

`--json` prints the same as JSON for scripts, and `--dry-run` leaves the board file alone.

## Pictures of a drawing

`e39g render <drawing.excalidraw>` writes a PNG next to the drawing, drawn by Excalidraw itself, so the picture has the same fonts, fills and arrows as the editor. Agents use it to check a drawing before handing it over. `-o <file>` picks the output, `--svg` (or an `-o` ending in `.svg`) writes an SVG, `--scale <n>` sets the pixel scale (2 by default), and `--dark` draws it in dark mode.

It uses [Excalidraw's own CLI](https://www.npmjs.com/package/@excalidraw/cli), which draws in a browser you already have: Chrome, Edge, Chromium or Firefox. Nothing is uploaded and no account is needed. It looks in the usual places; point it elsewhere with `--chrome <path>`.

## Checking a drawing

`e39g check <drawing.excalidraw>` lists layout problems, such as words that don't fit their card, arrows through cards, and overlapping cards. It exits with 1 when one of them is an error, with 0 when there are only warnings or nothing, and with 2 when it couldn't check. `--json` prints the list as JSON. It uses the same CLI as `e39g render`, so it needs a browser too and takes `--chrome <path>`.

Excalidraw's check also calls an arrow between two cards in the same kanban column a problem, because the arrow isn't part of the column's frame. That's normal on an e39g board, so e39g leaves it out.

## Templates

Four so far: `kanban`, `dependencies`, `impact-urgency` and `gantt`.

**`kanban`**: columns left to right, optional swimlanes (lanes) top to bottom, cards, arrows between cards (links), and free text (notes). For examples, see [a plain kanban board](examples/project.json) and [a week plan with lanes and an arrow](examples/week.json). Run `e39g schema` for the full format. The board file's `$schema` line gives you autocomplete and checks in editors such as VS Code.

Boards look like sticky notes on paper: cards are square grey notes with no outline, and a dashed line separates lanes. To make a card stand out, give it a `"color"`: `"red"` (such as for high priority), `"orange"`, `"yellow"`, `"green"`, `"blue"` or `"purple"`. Leave it out for grey, and keep most cards grey so the coloured ones mean something.

Text is drawn in Nunito, Excalidraw's "normal" font. To use another of the fonts Excalidraw's font picker shows first, set `"font"` in the board file to `"hand-drawn"` (Excalifont) or `"code"` (Comic Shanns). New text typed in the editor starts in the same font. Boxes and arrows are drawn with clean lines rather than hand-drawn ones, and so are new shapes drawn in the editor.

Each card has an optional `data` object for your own fields, such as an issue number. e39g keeps it on the card through every edit and never reads it.

**`dependencies`**: tasks and what blocks what, for untangling a plan ([example](examples/launch.json), [design](docs/templates/dependencies.md)). Each task lists the tasks it blocks, and e39g lays the board out from those arrows: columns from "Can start now" to "Waits on 3 in a row", and bands by any group field, such as owner or PR (`e39g draft --lanes pr` draws the same file by PR). Green means a task can start now, green with a dot on its corner means it's in progress, red means blocked, and faded grey means done; blocked is worked out from the arrows, so it never goes stale. An optional `tag` puts a few words in small caps above a card. `e39g draft` also prints what can start now and any PR that something outside it splits in two. `e39g read` reads it back: new and deleted arrows, cards dragged to another band, cards filled grey (done), and dots copied onto a card (in progress) or deleted (no longer in progress), edited words and tags, added and deleted tasks, and notes. Then it says what that means: what can start now, what became blocked, and any split. Arrows that would form a loop are refused, and the board file is left alone.

**`impact-urgency`**: tasks placed by how much they matter and how soon they must happen, for deciding what comes first ([example](examples/priorities.json), [design](docs/templates/impact-urgency.md)). Each task is a numbered dot, sized by its effort, on a board with impact going up and urgency going right. The nearer the top right corner, the earlier it comes, and a list beside the board shows the order, with a "This week stops here" line after the tasks there is room for. Dots are black above that line and grey below it, or, when the board file has `groups`, in the colour of the task's group. `e39g read` reads back dragged dots (new scores), resized dots (new effort), dots filled with another group's colour (new group), a dragged stop line, edited words, added and deleted tasks, and notes. Then it prints the new order and what crossed the line.

**`gantt`**: who does what, how long it takes, and when it all finishes ([example](examples/subtitles.json), [design](docs/templates/gantt.md)). Each task has an estimate, an owner and the tasks it blocks, and the board file says when each owner works. e39g works out every start and finish from those. One board file draws two ways: `bars`, a row per task with arrows between the bars, and `lanes`, a lane per owner that shows where work waits for someone (`e39g draft --view lanes`). Green can start now, red waits on something, faded grey is done. `e39g draft` also prints when the plan finishes and what can start now. `e39g read` reads back dragged bars (starts no earlier than there), resized bars (new estimates), new and deleted arrows, bars dragged to another lane (new owner), fills and dots (status), edited words, added and deleted tasks, and notes. Then it prints when the plan now finishes, what can start now, and what became blocked. Arrows that would form a loop are refused.

## What the drawing understands

This table is for `kanban`. The [`dependencies`](docs/templates/dependencies.md), [`impact-urgency`](docs/templates/impact-urgency.md) and [`gantt`](docs/templates/gantt.md) designs have their own.

| You do this in the editor | `e39g read` reports |
| --- | --- |
| Drag a card to another column or lane | The card moved |
| Drag a card up or down in its column | The cards were reordered |
| Change a card's words | The card was edited |
| Change a card's fill colour | The card's colour changed. Any shade from Excalidraw's colour picker counts as its family, so a dark red is red and pink is red too |
| Draw a box and type in it | A new card |
| Copy a card | A new card; the original keeps its id and data |
| Delete a card | The card was removed |
| Draw an arrow between two cards, with both ends snapped on | A new link |
| Type loose text next to a card | A note on that card |
| Type loose text away from every card | A note on the board |
| Rename a column's frame | The column was renamed |
| Add a frame | A new column |

A card or column you add gets an id made from its words or name plus a six-character code from its shape in the drawing, such as `buy-milk-x7k2q9`. The code stays with the shape, so rewording or moving the card later reads as an edit or a move, not as one card removed and another added, whichever editor you use. A card you write again after deleting one with the same words is a new shape, so it gets a new id and none of the old card's data. So does a card pasted into a different drawing.

Anything else, such as a sketch, a line, or a shape with no words, is ignored and counted in a warning. When e39g has to guess, such as for a card left between two columns or an arrow with a loose end, it says so in a warning.

## The local editor

`e39g open` serves Excalidraw from your own machine and saves your changes straight back to the file. It listens on `127.0.0.1` only, its link carries a random token that reading or saving the drawing needs, and it reads and writes only the file you opened. If the file changes on disk while the editor is open, it stops saving and asks you to reload, rather than overwriting the newer file.

### Other editors

You don't have to use `e39g open`. excalidraw.com, the VS Code Excalidraw extension, and the Obsidian Excalidraw plugin are built on the same Excalidraw library, so they should keep `customData` and frames too, though e39g's tests only cover its own editor. Save back to the same path and run `e39g read`, and if it reports changes you didn't make, use `e39g open` instead.

## For agents

[`skills/drafting-excalidraw-boards`](skills/drafting-excalidraw-boards/SKILL.md) is an Agent Skill that runs the whole loop: write the board file, draft, hand over to the user, read the changes back, and confirm before acting on them. [Install](#install) says how to link it for Claude Code or Codex.

The skill finds the CLI by following its own folder back to the clone it's linked from, so the agent needs no `e39g` command on PATH. A copy of the skill made some other way, such as with `npx skills add`, can't do that, and uses the `e39g` command on PATH instead.

## Development

```sh
npm install
npm run check    # type checks, tests, and the schema check
npm run build    # builds the CLI and the editor page into dist/
```

## License

[MIT](LICENSE)
