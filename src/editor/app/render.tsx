// The page `e39g render` opens in headless Chrome: it draws the drawing with
// Excalidraw's own export, so the picture matches what the editor shows, and
// posts it back to the local server.
import { exportToBlob, exportToSvg } from "@excalidraw/excalidraw";

const params = new URLSearchParams(location.hash.slice(1));
const token = params.get("token") ?? "";
const format = params.get("format") === "svg" ? "svg" : "png";
const scale = Number(params.get("scale")) || 2;
const theme = params.get("theme") === "dark" ? "dark" : "light";

async function post(body: Blob | string, type: string, error = false) {
  await fetch("/api/render", {
    method: "POST",
    headers: { "x-e39g-token": token, "content-type": type, ...(error ? { "x-e39g-render-error": "1" } : {}) },
    body,
  });
}

async function run() {
  const res = await fetch("/api/scene", { headers: { "x-e39g-token": token } });
  if (!res.ok) throw new Error(`Couldn't load the drawing: ${res.status} ${await res.text()}`);
  const scene = await res.json();
  const elements = (scene.elements ?? []).filter((e: { isDeleted?: boolean }) => !e.isDeleted);
  if (!elements.length) throw new Error("The drawing is empty.");
  const appState = { ...(scene.appState ?? {}), exportBackground: true, exportWithDarkMode: theme === "dark", exportScale: scale };
  const files = scene.files ?? {};
  if (format === "svg") {
    const svg = await exportToSvg({ elements, appState, files, exportPadding: 20 });
    await post(svg.outerHTML, "image/svg+xml");
  } else {
    const blob = await exportToBlob({ elements, appState, files, exportPadding: 20, mimeType: "image/png", getDimensions: (w: number, h: number) => ({ width: w * scale, height: h * scale, scale }) });
    await post(blob, "image/png");
  }
}

run().catch((err: unknown) => post(err instanceof Error ? err.message : String(err), "text/plain; charset=utf-8", true));
