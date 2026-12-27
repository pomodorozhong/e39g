# e39g

A CLI that drafts Excalidraw boards from a JSON board file, serves a local editor, and reads a person's edits back into the board file. See the README for what it does.

## Layout

- `src/cli.ts` and `src/bin.ts`: the `e39g` command.
- `src/dependencies/`: the dependencies template (what blocks what), laid out in the same parts as kanban plus `graph.ts`, the pure graph work. Its design is in `docs/templates/dependencies.md`.
- `src/gantt/`: the gantt template (when things happen): `schema.ts` and `board-file.ts` as in kanban, `schedule.ts`, which works out every start and finish, `time.ts`, the times it counts in, `draft.ts`, which draws both views, `read.ts` as in kanban, `axis.ts`, the time line, and `route.ts`, which finds arrows a way around the bars. Its design is in `docs/templates/gantt.md`.
- `src/impact-urgency/`: the impact and urgency template (what comes first), laid out in the same parts as kanban plus `order.ts`, the order and the zones, and `groups.ts`, the colour groups. Its design is in `docs/templates/impact-urgency.md`.
- `src/kanban/`: the kanban template: `schema.ts` (the board file format, in zod), `board-file.ts` (writing it), `draft.ts` (board file to drawing), `read.ts` (drawing back to board file, and the list of changes), `ids.ts` (ids for cards and columns a person added) and `palette.ts` (reading a fill as a card colour). The other templates use `ids.ts` and `palette.ts` too.
- `src/excalidraw/elements.ts`: builders for the Excalidraw elements e39g writes.
- `src/excalidraw/cli.ts`: runs the `excalidraw` command of `@excalidraw/cli`, which has no API to import.
- `src/editor/`: `server.ts` (the local editor's server) and `app/` (its page, built with Vite; `saver.ts` holds its save timing).
- `src/check/`: `e39g check`, which runs `@excalidraw/cli` and leaves out what isn't a problem on an e39g board.
- `src/render/`: `e39g render`, which runs `@excalidraw/cli`. Its tests draw in a real browser; without one they are skipped, except in CI.
- `schema/kanban.json`, `schema/dependencies.json`, `schema/impact-urgency.json` and `schema/gantt.json`: generated from each template's `schema.ts` by `npm run schema`. Never edit them by hand.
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
