// Copies Excalidraw's fonts next to the built editor page, so `e39g open`
// works offline instead of fetching fonts from a CDN.
import { cp } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// The package's entry is dist/prod/index.js, with the fonts beside it.
const fonts = new URL("./fonts", import.meta.resolve("@excalidraw/excalidraw"));
await cp(fileURLToPath(fonts), fileURLToPath(new URL("../dist/editor-app/fonts", import.meta.url)), { recursive: true });
