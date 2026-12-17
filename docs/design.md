# Design notes

Why e39g's drawings look and read the way they do, and the Excalidraw behaviour that depends on. The README covers what users see; this covers what to keep in mind when changing it.

## Identity

- **Drafted elements** have ids of the form `e39g:<kind>:<id>` (`e39g:card:book-van`, `e39g:card-text:book-van`). Board ids can't contain `:`, so these never collide. An earlier `e39g-card-<id>-text` form did collide, for a card `alt-text` and the words of card `alt`, and Excalidraw then gave one of them a new id, which detached the card's words.
- **Each drafted element also carries `customData.e39g`**, with its kind and board id. `e39g read` trusts this tag, not the element id, so it survives Excalidraw renaming things. When a card is copied, the copy carries the same tag, so the element whose id matches `e39g:card:<id>` keeps the board id and the copy is treated as new.
- **Cards and columns a person adds** have no tag. `e39g read` names them after their words plus a six-character code hashed from the shape's Excalidraw id, such as `buy-milk-x7k2q9`, and on later reads finds them again by that code in the board file. Excalidraw keeps an element's id through every edit, undo and reload, gives a copy a new one, and never reuses one. So an added card keeps its id when reworded or moved, in any Excalidraw editor, and a card written again after a deleted one gets a new id. Pasting into another drawing, or two elements that share an id, gives a shape a new id, and then the card reads as new.
- We tried having e39g's editor write tags into the drawing on save instead. It only worked in that editor, and it couldn't stop a new card from taking a deleted card's id across sessions, because Excalidraw drops deleted elements from the saved file. Having `e39g read` write tags was ruled out too: the open editor would see the file change on disk and stop saving.
- **Card `data` belongs to the board file.** When the board file has a card, its `data` wins over what the drawing recorded at draft time, so agents can add data between reads.
- **Notes** are matched to the nearest card, but a drafted note also records its card (`near`) and stays with it while within `LAYOUT.noteDistance`. The room left under a card for an arrow can put the next card closer to the note than its own card is.

## Look

- **Clean lines:** every element has `roughness: 0` (Excalidraw's "Architect" style), and new shapes start that way too (`currentItemRoughness`). Text is Nunito (font family 6), with `"hand-drawn"` (Excalifont, 5) and `"code"` (Comic Shanns, 8) as options.
- **Cards** are square sticky notes with no outline. Grey `#ced4da` is the default; other colours are only for cards that must stand out, such as red for high priority. Fills come from Excalidraw's own palette, so its colour picker shows them.
- **Reading colours:** a fill is matched to the nearest of every shade in Excalidraw's picker, grouped by the card colour it means (`src/kanban/palette.ts`): pink counts as red, cyan and indigo as blue, teal and lime as green, grape as purple, bronze as orange, and black and white as grey. Matching against only the seven pale card fills read most darker shades as the wrong colour.
- **Links between columns** are Excalidraw elbow arrows that run down from one card's bottom, across through room left under both cards, and up into the other, with a filled triangle head. Solid curves looked sketchy even at roughness 0, because Excalidraw draws each solid stroke twice and on curves the two strokes drift apart; straight segments don't show it. Links within a column are short straight arrows.
- **Lanes** are locked, see-through rectangles, with a locked dashed line between them.

## Dark mode

Excalidraw's dark mode doesn't swap colours: it draws the canvas through one fixed CSS filter, `invert(93%) hue-rotate(180deg)` (`THEME_FILTER` in the package). The file stores one colour per element, so there's no way to give a card a separate dark-mode colour in plain Excalidraw. Pick colours that work through the filter: pale yellow came out a muddy brown, which is why cards are grey, and grey `#ced4da` comes out a charcoal a clear step up from the dark background. `e39g read` sees the same colours in either mode.

## The CLI and the editor

- The CLI sets `process.exitCode` instead of calling `process.exit`. On macOS, writes to a pipe are asynchronous, and exiting at once cut `e39g read --json | …` off at 64 KiB.
- The editor saves 600 ms after the last edit, one save at a time, in `src/editor/app/saver.ts`, kept out of the React page so it can be tested. It warns before the tab closes while an edit is waiting, queued or being saved.
- A board too big for the window opens zoomed out to fit, through `scrollToContent` with `fitToViewport`, and never zoomed in past 100%.

## Checking the drawing by eye

Headless Chrome screenshots need the viewport set through the Chrome DevTools Protocol (`Emulation.setDeviceMetricsOverride`). Otherwise the window and the page disagree on height, and Excalidraw places frame names inside the frames instead of above them. Screenshots at device scale 1 make thin curves look jagged; use 2 or 3 to judge line quality.
