# e39g

A CLI that drafts Excalidraw boards from a JSON board file, serves a local editor, and reads a person's edits back into the board file. See the README for what it does.

## Layout

- `src/cli.ts` and `src/bin.ts`: the `e39g` command.
- `src/dependencies/`: the dependencies template (what blocks what), laid out in the same parts as kanban plus `graph.ts`, the pure graph work. Its design is in `docs/templates/dependencies.md`.
- `src/kanban/`: the kanban template: `schema.ts` (the board file format, in zod), `board-file.ts` (writing it), `draft.ts` (board file to drawing), `read.ts` (drawing back to board file, and the list of changes), `ids.ts` (ids for cards and columns a person added) and `palette.ts` (reading a fill as a card colour). The dependencies template uses `ids.ts` and `palette.ts` too.
- `src/excalidraw/elements.ts`: builders for the Excalidraw elements e39g writes.
- `src/editor/`: `server.ts` (the local editor's server) and `app/` (its page, and the render page `e39g render` opens, built with Vite; `saver.ts` holds the editor's save timing).
- `src/render/`: `e39g render`, which finds Chrome, opens the render page headless and writes the picture it posts back. Its tests need `npm run build` and a Chrome; without them they are skipped.
- `schema/kanban.json` and `schema/dependencies.json`: generated from each template's `schema.ts` by `npm run schema`. Never edit them by hand.
- `skills/drafting-excalidraw-boards/`: the Agent Skill that uses the CLI.
- `docs/`: design notes. Read `docs/design.md` (how ids work, why the drawing looks the way it does, Excalidraw quirks) before changing how ids work or how the drawing looks, and `docs/templates/` for each template's own design.

## Checks

Run `npm run check` before every commit: type checks, the tests, and a check that the files in `schema/` are up to date. Run `npm run build` when you change the editor page or the build.

## Rules

- e39g writes Excalidraw elements itself rather than through Excalidraw's own builder, which needs a browser. Tests load drafted boards with Excalidraw's real loader (in jsdom), so check that any new element still survives it.
- Everything a drawing means must be readable from the drawing: e39g's data goes in each element's `customData.e39g`, and columns are frames.
- Drafting must give the same file every time for the same board file.
- When the skill starts using something new in the CLI, raise `version` in `package.json` and the "needs e39g <version> or later" line in the skill's Requirements section, so an agent with an older CLI is told to update it. A test checks the skill never asks for a newer version than `package.json`.
- Keep test and example content made up: no real people, projects, or issue numbers.
- Write docs in plain English, one paragraph per line, with no hard wrapping.
