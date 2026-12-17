import { CaptureUpdateAction, Excalidraw, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import { StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { tagNewElements } from "../../kanban/ids.js";

type Status = { kind: "loading" | "saved" | "saving" | "unsaved" } | { kind: "error"; message: string };
type Scene = { elements: readonly unknown[]; appState: Record<string, unknown>; files: Record<string, unknown> };

const token = new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
const SAVE_DELAY = 600;

function App() {
  const [initial, setInitial] = useState<Scene | null>(null);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const version = useRef<string | null>(null);
  const lastSaved = useRef<string>("");
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<string | null>(null);
  const saving = useRef(false);
  /** An edit is waiting for the save delay to pass. */
  const waiting = useRef(false);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);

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

  const flush = useCallback(async () => {
    if (saving.current || pending.current === null) return;
    const body = pending.current;
    pending.current = null;
    saving.current = true;
    setStatus({ kind: "saving" });
    try {
      const res = await fetch("/api/scene", {
        method: "PUT",
        headers: { "x-e39g-token": token, "content-type": "application/json", ...(version.current ? { "if-match": version.current } : {}) },
        body,
      });
      if (res.status === 409) throw new Error("The file changed on disk. Reload the page to load it; your last change here was not saved.");
      if (!res.ok) throw new Error(await res.text());
      version.current = res.headers.get("etag");
      lastSaved.current = body;
      setStatus(pending.current === null ? { kind: "saved" } : { kind: "unsaved" });
    } catch (err) {
      setStatus({ kind: "error", message: (err as Error).message });
      saving.current = false;
      return;
    }
    saving.current = false;
    if (pending.current !== null) void flush();
  }, []);

  const onChange = useCallback(
    (elements: readonly any[], appState: any, files: any) => {
      if (!initial) return;
      if (!lastSaved.current) {
        // The first change event fires on load, before any edit: it is the baseline.
        lastSaved.current = serializeAsJSON(elements, appState, files, "local");
        return;
      }
      window.clearTimeout(timer.current);
      waiting.current = true;
      timer.current = window.setTimeout(() => {
        waiting.current = false;
        // Give cards and columns the person added their board ids now, so they keep them when
        // their words change or they move. Words still being typed wait for the next save.
        const editing = new Set<string>();
        const typing = appState.editingTextElement;
        if (typing) for (const id of [typing.id, typing.containerId]) if (id) editing.add(id);
        const tagged = tagNewElements(elements, editing);
        if (tagged) {
          api.current?.updateScene({ elements: tagged, captureUpdate: CaptureUpdateAction.NEVER });
          elements = tagged;
        }
        const body = serializeAsJSON(elements, appState, files, "local");
        if (body === lastSaved.current) return;
        pending.current = body;
        setStatus((s) => (s.kind === "error" ? s : { kind: "unsaved" }));
        void flush();
      }, SAVE_DELAY);
    },
    [initial, flush],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      // Ask before closing while an edit is still waiting to be saved, or being saved.
      if (waiting.current || pending.current !== null || saving.current) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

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
      initialData={{ elements: initial.elements as any, appState: { ...initial.appState, collaborators: new Map() } as any, files: initial.files as any, scrollToContent: true }}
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
