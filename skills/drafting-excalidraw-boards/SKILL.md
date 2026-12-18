---
name: drafting-excalidraw-boards
description: Draft a board as an Excalidraw drawing with the e39g CLI, let the user rearrange it by hand, then read their edits back as structured changes. Use when the user wants to sort, plan, or reorganize items visually, such as a kanban board or a weekly plan, and correct an agent's draft by dragging things around, or when they mention e39g or ask what they changed on an e39g board. Not for drawings made only to look at, and not for editing an .excalidraw file's JSON by hand.
---

# Draft an Excalidraw board with e39g

e39g keeps two files side by side:

- **The board file** (`<name>.json`): the board's content in a small, strict format. You write it, and `e39g read` rewrites it after the user's edits. It is the only file you read or write.
- **The drawing** (`<name>.excalidraw`): the same content as an Excalidraw drawing. `e39g draft` makes it, and the user edits it. Never read or edit its JSON yourself: it is noisy, and `e39g read` already turns it into exact changes.

## Requirements

The `e39g` CLI and Node.js 20 or later. e39g isn't on npm yet, so it's installed from a clone of https://github.com/pomodorozhong/e39g:

```sh
git clone https://github.com/pomodorozhong/e39g.git
cd e39g
npm ci                # also builds dist/
npm install -g .      # puts the e39g command on PATH
```

Before step 1, run `e39g --help`. If the command isn't found:

1. Look for an existing clone, such as `~/repo/e39g` or wherever the user keeps repos, with a built `dist/bin.js` in it. If there is one, run e39g as `node <clone>/dist/bin.js` for the rest of the session, and tell the user that `npm install -g .` in the clone would put `e39g` on PATH.
2. If there's no clone, show the user the install commands above and ask before running them: they clone a repo and install a global command. Stop until it's installed.

Don't install it from `github:pomodorozhong/e39g` with npm: npm skips the build step for global installs from git, so the command is broken.

## 1. Write the board file

The only template so far is `kanban`. Start from `e39g new kanban <name>.json`, or write the file directly. `e39g schema` prints the full format; the short version:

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

## 2. Draft the drawing and hand it over

1. Run `e39g draft <name>.json`. It writes `<name>.excalidraw` next to it, and refuses to draw over an existing drawing because the user may have edited it. If one exists, run step 3 on it first. Use `--force` only when the user says to throw their edits away.
2. Ask the user to run `e39g open <name>.excalidraw`, or run it yourself in the background if they ask. It opens a local editor that saves to the file as they go. They can also open the file in excalidraw.com or another Excalidraw editor and save it back to the same path.
3. Tell them, in a line or two, what the drawing understands:
   - Drag cards between columns and lanes, and up or down to reorder them.
   - Add a card by drawing a box and typing in it; delete one by deleting its box.
   - Draw an arrow from one card to another, snapping both ends on, to add a link.
   - Change a card's fill colour, such as red for high priority.
   - Type loose text next to a card to leave a note on it, such as why it moved.
4. Wait until they say they're done.

## 3. Read the edits back

Run `e39g read <name>.excalidraw`. It compares the drawing with the board file, prints one line per change, then rewrites the board file. Add `--json` for structured output, or `--dry-run` to look without rewriting the file.

- Treat the change list as what the user did. Notes next to a card are often their reason: read them with the changes.
- Read every warning. A warning means e39g had to guess, such as a card dropped between two columns or an arrow with a loose end. Ask the user about each guess that matters before acting on it.
- Cards the user added get ids made from their words plus a code from their shape, such as `buy-milk-x7k2q9`, and keep those ids if the user rewords them later. Don't rename these ids in the board file: the code is how `e39g read` finds the card again. They have no `data`: fill it in the board file if your workflow needs it, and e39g keeps it from then on.

## 4. Confirm, then act

Before you change anything outside the board file, such as notes, issues, or plans, tell the user in plain words what you think they meant and what you will do. For example: "You moved the release notes to Thursday and noted it waits on the review, so I'll mark it blocked." Act once they confirm.

For another round, change the board file, then run `e39g draft <name>.json --force`. Only do this right after a read, so no edits are lost.
