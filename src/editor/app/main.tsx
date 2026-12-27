import { Excalidraw, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Saver, type Status } from "./saver.js";

type Scene = { elements: readonly unknown[]; appState: Record<string, unknown>; files: Record<string, unknown> };

const token = new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
const SAVE_DELAY = 600;
const systemDark = matchMedia("(prefers-color-scheme: dark)");

/** The drawing's own theme if it sets one, or else the system's: dark when macOS (or any OS) is in dark mode. */
function startTheme(appState: Record<string, unknown>): "light" | "dark" {
  if (appState.theme === "light" || appState.theme === "dark") return appState.theme;
  return systemDark.matches ? "dark" : "light";
}

function App() {
  const [initial, setInitial] = useState<Scene | null>(null);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const version = useRef<string | null>(null);

  useEffect(() => {
    fetch("/api/scene", { headers: { "x-e39g-token": token } })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 403 ? "This link is missing its token. Open the link that e39g printed." : await res.text());
        version.current = res.headers.get("etag");
        setName(decodeURIComponent(res.headers.get("x-e39g-name") ?? ""));
        const scene = await res.json();
        setInitial({ elements: scene.elements ?? [], appState: scene.appState ?? {}, files: scene.files ?? {} });
        setStatus({ kind: "saved" });
      })
      .catch((err: Error) => setStatus({ kind: "error", message: err.message }));
  }, []);

  useEffect(() => {
    if (name) document.title = `${name} - e39g`;
  }, [name]);

  const [saver] = useState(
    () =>
      new Saver({
        delay: SAVE_DELAY,
        onStatus: setStatus,
        async write(body) {
          const res = await fetch("/api/scene", {
            method: "PUT",
            headers: { "x-e39g-token": token, "content-type": "application/json", ...(version.current ? { "if-match": version.current } : {}) },
            body,
          });
          if (res.status === 409) throw new Error("The file changed on disk. Reload the page to load it; your last change here was not saved.");
          if (!res.ok) throw new Error(await res.text());
          version.current = res.headers.get("etag");
        },
      }),
  );

  // Follow the system when it switches between light and dark, until the theme is picked by hand in the editor's menu.
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const followSystem = useRef(true);
  const lastTheme = useRef<string | null>(null);
  useEffect(() => {
    const follow = () => {
      if (!followSystem.current || !api.current) return;
      const theme = systemDark.matches ? "dark" : "light";
      lastTheme.current = theme;
      api.current.updateScene({ appState: { theme } as any });
    };
    systemDark.addEventListener("change", follow);
    return () => systemDark.removeEventListener("change", follow);
  }, []);
  const watchTheme = useCallback((theme: string) => {
    if (lastTheme.current !== null && theme !== lastTheme.current) followSystem.current = false;
    lastTheme.current = theme;
  }, []);

  const onChange = useCallback(
    (elements: readonly any[], appState: any, files: any) => {
      if (!initial) return;
      watchTheme(appState.theme);
      if (!saver.hasBaseline) {
        // The first change event fires on load, before any edit: it is the baseline.
        saver.baseline(serializeAsJSON(elements, appState, files, "local"));
        return;
      }
      saver.change(() => serializeAsJSON(elements, appState, files, "local"));
    },
    [initial, saver, watchTheme],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      // Ask before closing while an edit is still waiting to be saved, or being saved.
      if (saver.hasUnsavedWork()) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [saver]);

  // Show the whole board when it opens: zoom out if it doesn't fit, but never zoom in past 100%.
  const fitOnce = useRef(false);
  const onApi = useCallback((excalidraw: ExcalidrawImperativeAPI) => {
    api.current = excalidraw;
    if (fitOnce.current) return;
    fitOnce.current = true;
    requestAnimationFrame(() => {
      const elements = excalidraw.getSceneElements();
      if (!elements.length) return;
      const left = Math.min(...elements.map((e) => e.x));
      const top = Math.min(...elements.map((e) => e.y));
      const right = Math.max(...elements.map((e) => e.x + e.width));
      const bottom = Math.max(...elements.map((e) => e.y + e.height));
      const { width, height } = excalidraw.getAppState();
      if (right - left > width * 0.9 || bottom - top > (height - 140) * 0.9)
        excalidraw.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.85, animate: false });
    });
  }, []);

  if (!initial)
    return <div className="e39g-message">{status.kind === "error" ? status.message : "Loading the drawing…"}</div>;

  const label =
    status.kind === "error" ? status.message : status.kind === "saving" ? "Saving…" : status.kind === "unsaved" ? "Unsaved changes" : `Saved to ${name}`;

  return (
    <Excalidraw
      initialData={{ elements: initial.elements as any, appState: { ...initial.appState, theme: startTheme(initial.appState), collaborators: new Map() } as any, files: initial.files as any, scrollToContent: true }}
      onChange={onChange}
      excalidrawAPI={onApi}
      renderTopRightUI={() => <div className={`e39g-status${status.kind === "error" ? " error" : ""}`}>{label}</div>}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
