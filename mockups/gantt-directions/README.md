# Gantt template: five directions (mockups)

Throwaway mockups for picking a direction for the planned Gantt template. They are not the template, and nothing in `src/` uses them. Delete this folder once a direction is picked.

Open `index.html` in a browser, straight from disk (no server or build needed). It links to the five directions, each with its idea, strengths and trade-offs, and lists the open questions. Each direction page draws the same sample plan from `plan.js`, lets you edit it, and lists what `e39g read` would report for the edits.

- `plan.js`: the sample plan, written as a board file for a would-be `gantt` template. It copies the shape of a real working-order table with made-up words.
- `core.js`: the parts the pages share: the scheduler that works out every start and finish from the estimates, the blockers and when each worker can work, the change list, and the page chrome.
- `shared.css`: the shared look. Boards use Excalidraw's palette, and in dark mode Excalidraw's own canvas filter, so dark mode shows what the drawing would look like in e39g's editor.
- `screenshots/`: each page in light and dark mode, the whole page and the board alone.

The theme button on each page cycles between following the system, light, and dark.
