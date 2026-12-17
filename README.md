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

e39g isn't on npm yet. Clone it, build it, and install the clone globally:

```sh
git clone https://github.com/pomodorozhong/e39g.git
cd e39g
npm ci                # also builds dist/
npm install -g .      # links the e39g command to this clone
```

It needs Node.js 20 or later. To update, run `git pull && npm ci` in the clone. (`npm install -g github:pomodorozhong/e39g` doesn't work: npm skips the build step for global installs from git.)

## Quick start

```sh
e39g new kanban week.json     # a starter board file
e39g draft week.json          # writes week.excalidraw
e39g open week.excalidraw     # edit it in your browser; it saves as you go
e39g read week.excalidraw     # lists your changes and rewrites week.json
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

## Templates

Only `kanban` so far: columns left to right, optional swimlanes (lanes) top to bottom, cards, arrows between cards (links), and free text (notes). For examples, see [a plain kanban board](examples/project.json) and [a week plan with lanes and an arrow](examples/week.json). Run `e39g schema` for the full format. The board file's `$schema` line gives you autocomplete and checks in editors such as VS Code.

Boards look like sticky notes on paper: cards are square grey notes with no outline, and a dashed line separates lanes. To make a card stand out, give it a `"color"`: `"red"` (such as for high priority), `"orange"`, `"yellow"`, `"green"`, `"blue"` or `"purple"`. Leave it out for grey, and keep most cards grey so the coloured ones mean something.

Text is drawn in Nunito, Excalidraw's "normal" font. To use another of the fonts Excalidraw's font picker shows first, set `"font"` in the board file to `"hand-drawn"` (Excalifont) or `"code"` (Comic Shanns). New text typed in the editor starts in the same font. Boxes and arrows are drawn with clean lines rather than hand-drawn ones, and so are new shapes drawn in the editor.

Each card has an optional `data` object for your own fields, such as an issue number. e39g keeps it on the card through every edit and never reads it.

## What the drawing understands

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

When the editor saves, it gives each card and column you added its id, made from its words or name, and stores it in the drawing. From then on, rewording or moving that card reads as an edit or a move, not as one card removed and another added. Only e39g's own editor does this; see [Other editors](#other-editors).

Anything else, such as a sketch, a line, or a shape with no words, is ignored and counted in a warning. When e39g has to guess, such as for a card left between two columns or an arrow with a loose end, it says so in a warning.

## The local editor

`e39g open` serves Excalidraw from your own machine and saves your changes straight back to the file. It listens on `127.0.0.1` only, its link carries a random token that reading or saving the drawing needs, and it reads and writes only the file you opened. If the file changes on disk while the editor is open, it stops saving and asks you to reload, rather than overwriting the newer file.

### Other editors

You don't have to use `e39g open`. excalidraw.com, the VS Code Excalidraw extension, and the Obsidian Excalidraw plugin are built on the same Excalidraw library, so they should keep `customData` and frames too, though e39g's tests only cover its own editor. Save back to the same path and run `e39g read`, and if it reports changes you didn't make, use `e39g open` instead.

One thing works only in e39g's editor: giving cards and columns you add their ids. Added in another editor, a card has no id in the drawing, so `e39g read` makes one from its words each time it reads. If you add a card there and later reword it, `e39g read` reports the old card removed and a new one added, rather than an edit, and any data the agent gave the card is lost. The same goes for a column you add and then rename. Cards that e39g drafted keep their ids in any editor.

## For agents

[`skills/drafting-excalidraw-boards`](skills/drafting-excalidraw-boards/SKILL.md) is an Agent Skill that runs the whole loop: write the board file, draft, hand over to the user, read the changes back, and confirm before acting on them. To use it with Claude Code, link it into your skills folder:

```sh
ln -s "$PWD/skills/drafting-excalidraw-boards" ~/.claude/skills/   # run in the clone
```

## Development

```sh
npm install
npm run check    # type checks, tests, and the schema check
npm run build    # builds the CLI and the editor page into dist/
```

## License

[MIT](LICENSE)
