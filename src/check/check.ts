import { resolve } from "node:path";
import { ExcalidrawCliError, runExcalidraw } from "../excalidraw/cli.js";

/** A layout problem Excalidraw's CLI found, such as text that doesn't fit its card. */
export interface LayoutIssue {
  type: string;
  severity: "error" | "warning";
  elementIds: string[];
  message: string;
}

interface SceneElement {
  id?: string;
  type?: string;
  containerId?: string | null;
  customData?: { e39g?: { kind?: string } };
}

/** The most the CLI lists. */
const MAX_ISSUES = 1000;

/**
 * Leave out what isn't a problem on an e39g board. The CLI treats frames as slides, so it wants
 * everything inside a frame to belong to it. e39g's frames are columns, and an arrow never belongs
 * to one, not even an arrow between two cards in the same column.
 *
 * On a gantt board, hour and day lines run behind the words, and an arrow turns back to enter a task that
 * starts the moment its blocker ends. Both are how such a chart looks.
 */
export function relevantIssues(issues: LayoutIssue[], scene: unknown): LayoutIssue[] {
  const elements = (scene as { elements?: SceneElement[] } | null)?.elements ?? [];
  const byId = new Map(elements.map((e) => [e.id, e]));
  const arrows = new Set(elements.filter((e) => e?.type === "arrow").map((e) => e.id));
  const onArrow = new Set(elements.filter((e) => arrows.has(e?.id) || arrows.has(e?.containerId ?? undefined)).map((e) => e.id));
  const kinds = new Map(elements.map((e) => [e.id, e.customData?.e39g?.kind]));
  const gantt = [...kinds.values()].includes("timeline");
  const expected = (issue: LayoutIssue) =>
    (issue.type === "not_in_frame" && issue.elementIds.some((id) => onArrow.has(id))) ||
    (gantt && issue.type === "line_through_text" && issue.elementIds.some((id) => kinds.get(id) === "grid" && byId.get(id)?.type === "line")) ||
    (gantt && issue.type === "arrow_detour" && issue.elementIds.some((id) => kinds.get(id) === "blocks"));
  return issues.filter((issue) => !expected(issue));
}

/** Find layout problems in a drawing with Excalidraw's own CLI. `scene` is the parsed file. */
export async function checkDrawing(options: { file: string; scene: unknown; chrome?: string }): Promise<LayoutIssue[]> {
  const { stdout, stderr } = await runExcalidraw("check", [resolve(options.file), "--max-issues", String(MAX_ISSUES)], { browser: options.chrome });
  // It exits with 1 both when it finds errors and when it fails, but prints its findings only when it worked.
  let issues: LayoutIssue[] | undefined;
  try {
    issues = (JSON.parse(stdout) as { issues?: LayoutIssue[] }).issues;
  } catch {
    // Not findings: reported below.
  }
  if (!Array.isArray(issues)) throw new ExcalidrawCliError(`Couldn't check the drawing: ${stderr || "Excalidraw's CLI printed no result."}`);
  return relevantIssues(issues, options.scene);
}
