import { spawn } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { parseArgs } from "node:util";
import { checkDrawing } from "./check/check.js";
import { startEditor } from "./editor/server.js";
import { formatDependenciesBoard, starterDependenciesBoard } from "./dependencies/board-file.js";
import { describeBoard, draftDependencies } from "./dependencies/draft.js";
import { describeChange as describeDependenciesChange, readDependencies } from "./dependencies/read.js";
import { dependenciesJsonSchema, parseDependenciesBoard, type DependenciesBoard } from "./dependencies/schema.js";
import { ExcalidrawCliError } from "./excalidraw/cli.js";
import { formatGanttBoard, starterGanttBoard } from "./gantt/board-file.js";
import { describeBoard as describeGanttBoard, draftGantt } from "./gantt/draft.js";
import { describeChange as describeGanttChange, readGantt } from "./gantt/read.js";
import { ganttJsonSchema, parseGanttBoard, VIEWS, type GanttBoard, type GanttView } from "./gantt/schema.js";
import { formatImpactUrgencyBoard, starterImpactUrgencyBoard } from "./impact-urgency/board-file.js";
import { describeBoard as describeImpactUrgencyBoard, draftImpactUrgency } from "./impact-urgency/draft.js";
import { describeChange as describeImpactUrgencyChange, readImpactUrgency } from "./impact-urgency/read.js";
import { impactUrgencyJsonSchema, parseImpactUrgencyBoard, type ImpactUrgencyBoard } from "./impact-urgency/schema.js";
import { formatKanbanBoard, starterKanbanBoard } from "./kanban/board-file.js";
import { draftKanban } from "./kanban/draft.js";
import { describeChange, readKanban } from "./kanban/read.js";
import { BoardFileError, kanbanJsonSchema, parseKanbanBoard, type KanbanBoard } from "./kanban/schema.js";
import { renderToFile } from "./render/render.js";
import { readVersion } from "./version.js";

const HELP = `e39g: excalidraw but made for agent assisted thinking

Usage:
  e39g new <kanban|dependencies|impact-urgency|gantt> <board.json> [--title <title>]
      Write a starter board file.
  e39g draft <board.json> [-o <drawing.excalidraw>] [--force] [--lanes <field>] [--view <bars|lanes>]
      Draw the board file as an Excalidraw drawing (next to it by default).
      For a dependencies board, --lanes picks the group field drawn as bands.
      For a gantt board, --view picks one row per task or one lane per owner.
  e39g open <drawing.excalidraw> [--port <n>] [--no-browser]
      Edit the drawing in a local editor that saves back to the file.
  e39g render <drawing.excalidraw> [-o <picture>] [--svg] [--scale <n>] [--dark] [--chrome <path>]
      Draw a PNG (or SVG) of the drawing with Excalidraw's own CLI, in an installed browser.
  e39g check <drawing.excalidraw> [--json] [--chrome <path>]
      List layout problems, such as words that don't fit or arrows through cards. Exits with 1 if any is an error.
  e39g read <drawing.excalidraw> [--board <board.json>] [--dry-run] [--json]
      Read the drawing back into its board file and list what changed.
  e39g schema [kanban|dependencies|impact-urgency|gantt]
      Print the JSON schema for a template's board files (kanban by default).
  e39g --version
      Print the version of e39g.
`;

export const VERSION = readVersion(new URL(".", import.meta.url));

class UsageError extends Error {}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const sibling = (path: string, ext: string) => join(dirname(path), `${basename(path, extname(path))}${ext}`);

async function readJson(path: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    throw new UsageError(`Can't read ${path}.`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new BoardFileError(`${path} is not valid JSON: ${(err as Error).message}`);
  }
}

const TEMPLATES = ["kanban", "dependencies", "impact-urgency", "gantt"] as const;
type Template = (typeof TEMPLATES)[number];

type AnyBoard = KanbanBoard | DependenciesBoard | ImpactUrgencyBoard | GanttBoard;

/** The board file a drawing is read against, if there is one. It must be of the drawing's template. */
async function loadPrevious<T extends Template>(boardFile: string, drawing: string, template: T): Promise<Extract<AnyBoard, { template: T }> | undefined> {
  if (!(await exists(boardFile))) return undefined;
  const board = await loadAnyBoard(boardFile);
  if (board.template !== template) throw new UsageError(`${boardFile} is a ${board.template} board, but ${drawing} is a ${template} drawing.`);
  return board as Extract<AnyBoard, { template: T }>;
}

/** Read a board file of any template, picking the parser from its "template" field. */
async function loadAnyBoard(path: string): Promise<AnyBoard> {
  const value = await readJson(path);
  try {
    const template = (value as { template?: unknown } | null)?.template;
    if (template === "dependencies") return parseDependenciesBoard(value);
    if (template === "impact-urgency") return parseImpactUrgencyBoard(value);
    if (template === "gantt") return parseGanttBoard(value);
    return parseKanbanBoard(value);
  } catch (err) {
    if (err instanceof BoardFileError) throw new BoardFileError(`${path}: ${err.message}`);
    throw err;
  }
}

/** The time on this computer's clock, in the minutes gantt boards count in. */
const localNow = () => Math.floor(Date.now() / 60_000) - new Date().getTimezoneOffset();

async function cmdNew(args: string[]) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { title: { type: "string" }, force: { type: "boolean" } } });
  const [template, file] = positionals;
  if (!TEMPLATES.includes(template as Template)) throw new UsageError(`Name a template, one of ${TEMPLATES.map((t) => `"${t}"`).join(", ")}: e39g new kanban <board.json>`);
  if (!file) throw new UsageError(`Name the board file to write: e39g new ${template} <board.json>`);
  if (!values.force && (await exists(file))) throw new UsageError(`${file} already exists. Pass --force to replace it.`);
  const starters: Record<Template, () => string> = {
    kanban: () => formatKanbanBoard(starterKanbanBoard(values.title)),
    dependencies: () => formatDependenciesBoard(starterDependenciesBoard(values.title)),
    "impact-urgency": () => formatImpactUrgencyBoard(starterImpactUrgencyBoard(values.title)),
    gantt: () => formatGanttBoard(starterGanttBoard(values.title, localNow())),
  };
  await writeFile(file, starters[template as Template]());
  console.log(`Wrote ${file}. Next: e39g draft ${file}`);
}

async function cmdDraft(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string", short: "o" }, force: { type: "boolean" }, lanes: { type: "string" }, view: { type: "string" } },
  });
  const [file] = positionals;
  if (!file) throw new UsageError("Name the board file: e39g draft <board.json>");
  const board = await loadAnyBoard(file);
  if (values.lanes !== undefined && board.template !== "dependencies") throw new UsageError("--lanes is only for dependencies boards.");
  if (values.view !== undefined && board.template !== "gantt") throw new UsageError("--view is only for gantt boards.");
  if (values.view !== undefined && !VIEWS.includes(values.view as GanttView)) throw new UsageError(`--view must be ${VIEWS.join(" or ")}, not "${values.view}".`);
  if (board.template === "dependencies" && values.lanes !== undefined && !Object.hasOwn(board.groups ?? {}, values.lanes))
    throw new UsageError(`--lanes: ${file} has no group field called "${values.lanes}". It has: ${Object.keys(board.groups ?? {}).join(", ") || "none"}.`);
  const out = values.out ?? sibling(file, ".excalidraw");
  if (!values.force && (await exists(out)))
    throw new UsageError(`${out} already exists and may hold edits. Run e39g read on it first, or pass --force to draw over it.`);
  const drawing =
    board.template === "dependencies"
      ? draftDependencies(board, { lanes: values.lanes })
      : board.template === "impact-urgency"
        ? draftImpactUrgency(board)
        : board.template === "gantt"
          ? draftGantt(board, { view: values.view as GanttView | undefined })
          : draftKanban(board);
  await writeFile(out, `${JSON.stringify(drawing, null, 2)}\n`);
  console.log(`Wrote ${out}. Next: e39g open ${out}`);
  if (board.template === "dependencies") console.log(describeBoard(board).join("\n"));
  if (board.template === "impact-urgency") console.log(describeImpactUrgencyBoard(board).join("\n"));
  if (board.template === "gantt") console.log(describeGanttBoard(board).join("\n"));
}

async function cmdRead(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { board: { type: "string" }, "dry-run": { type: "boolean" }, json: { type: "boolean" } },
  });
  const [file] = positionals;
  if (!file) throw new UsageError("Name the drawing: e39g read <drawing.excalidraw>");
  const scene = await readJson(file);
  const template = templateOf(scene);
  if (template === "dependencies") return readDependenciesDrawing(file, scene, values);
  if (template === "impact-urgency") return readImpactUrgencyDrawing(file, scene, values);
  if (template === "gantt") return readGanttDrawing(file, scene, values);
  const boardFile = values.board ?? sibling(file, ".json");
  const previous = await loadPrevious(boardFile, file, "kanban");
  const result = readKanban(scene, previous);
  const board = parseKanbanBoard(result.board);
  if (!values["dry-run"]) await writeFile(boardFile, formatKanbanBoard(board));

  if (values.json) {
    console.log(JSON.stringify({ boardFile, written: !values["dry-run"], ...result, board }, null, 2));
    return;
  }
  const lines: string[] = [];
  if (result.changes === null) lines.push(`No board file to compare with, so this lists no changes.`);
  else if (result.changes.length === 0) lines.push("No changes.");
  else {
    lines.push("Changes:");
    for (const c of result.changes) lines.push(`- ${describeChange(c, board, previous)}`);
  }
  if (result.warnings.length) {
    lines.push("", "Warnings:");
    for (const w of result.warnings) lines.push(`- ${w}`);
  }
  lines.push("", values["dry-run"] ? `Dry run: ${boardFile} was not changed.` : `Wrote ${boardFile}.`);
  console.log(lines.join("\n"));
}

async function readDependenciesDrawing(file: string, scene: unknown, values: { board?: string; "dry-run"?: boolean; json?: boolean }) {
  const boardFile = values.board ?? sibling(file, ".json");
  const previous = await loadPrevious(boardFile, file, "dependencies");
  const result = readDependencies(scene, previous);
  refuseLoop(boardFile, result, values.json);
  const board = parseDependenciesBoard(result.board);
  const write = !values["dry-run"];
  if (write) await writeFile(boardFile, formatDependenciesBoard(board));
  if (values.json) {
    console.log(JSON.stringify({ boardFile, written: write, ...result, board }, null, 2));
    return;
  }
  printReport(boardFile, write, result.changes?.map((c) => describeDependenciesChange(c, board, previous)), result);
}

async function readGanttDrawing(file: string, scene: unknown, values: { board?: string; "dry-run"?: boolean; json?: boolean }) {
  const boardFile = values.board ?? sibling(file, ".json");
  const previous = await loadPrevious(boardFile, file, "gantt");
  const result = readGantt(scene, previous);
  refuseLoop(boardFile, result, values.json);
  const board = parseGanttBoard(result.board);
  const write = !values["dry-run"];
  if (write) await writeFile(boardFile, formatGanttBoard(board));
  if (values.json) {
    console.log(JSON.stringify({ boardFile, written: write, ...result, board }, null, 2));
    return;
  }
  printReport(boardFile, write, result.changes?.map((c) => describeGanttChange(c, board, previous)), result);
}

/** Stop before writing a board file whose arrows form a loop, naming the tasks in it. */
function refuseLoop(boardFile: string, result: { loop: string[] | null }, json: boolean | undefined) {
  if (!result.loop) return;
  const loop = [...result.loop, result.loop[0]].map((t) => `"${t}"`).join(" → ");
  if (json) console.log(JSON.stringify({ boardFile, written: false, ...result }, null, 2));
  throw new BoardFileError(`The arrows now form a loop, so none of these tasks could ever start: ${loop}. Delete one of those arrows and read again. ${boardFile} was not changed.`);
}

async function readImpactUrgencyDrawing(file: string, scene: unknown, values: { board?: string; "dry-run"?: boolean; json?: boolean }) {
  const boardFile = values.board ?? sibling(file, ".json");
  const previous = await loadPrevious(boardFile, file, "impact-urgency");
  const result = readImpactUrgency(scene, previous);
  const board = parseImpactUrgencyBoard(result.board);
  const write = !values["dry-run"];
  if (write) await writeFile(boardFile, formatImpactUrgencyBoard(board));
  if (values.json) {
    console.log(JSON.stringify({ boardFile, written: write, ...result, board }, null, 2));
    return;
  }
  printReport(boardFile, write, result.changes?.map((c) => describeImpactUrgencyChange(c, board, previous)), result);
}

/** Print what `read` found: the changes (none when there was no board file to compare with), what they mean, and the warnings. */
function printReport(boardFile: string, written: boolean, changes: string[] | undefined, { meaning, warnings }: { meaning: string[]; warnings: string[] }) {
  const lines: string[] = [];
  if (!changes) lines.push("No board file to compare with, so this lists no changes.");
  else if (changes.length === 0) lines.push("No changes.");
  else lines.push("Changes:", ...changes.map((c) => `- ${c}`));
  if (meaning.length) lines.push("", "What this means:", ...meaning.map((m) => `- ${m}`));
  if (warnings.length) lines.push("", "Warnings:", ...warnings.map((w) => `- ${w}`));
  lines.push("", written ? `Wrote ${boardFile}.` : `Dry run: ${boardFile} was not changed.`);
  console.log(lines.join("\n"));
}

/**
 * The template a drawing was drafted from: what its title's tag says, or, when the title was deleted,
 * the background only one template draws. Its tasks don't count: they can be pasted in from another board.
 */
function templateOf(scene: unknown): string | undefined {
  const elements = (scene as { elements?: { customData?: { e39g?: { kind?: string; template?: string; wait?: number } } }[] } | null)?.elements ?? [];
  const tags = elements.flatMap((e) => e?.customData?.e39g ?? []);
  const title = tags.find((t) => t.kind === "title");
  if (title) return title.template;
  if (tags.some((t) => t.kind === "middle" || t.kind === "axis" || t.kind === "zone")) return "impact-urgency";
  if (tags.some((t) => t.kind === "timeline")) return "gantt";
  // Kanban's columns are tagged too, but only a dependencies board's say how long their tasks wait.
  if (tags.some((t) => t.kind === "column" && t.wait !== undefined)) return "dependencies";
  return undefined;
}

function openBrowser(url: string) {
  const [cmd, ...cmdArgs] =
    process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
  spawn(cmd, cmdArgs, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

async function cmdOpen(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { port: { type: "string" }, "no-browser": { type: "boolean" } },
  });
  const [file] = positionals;
  if (!file) throw new UsageError("Name the drawing: e39g open <drawing.excalidraw>");
  if (!(await exists(file))) throw new UsageError(`${file} doesn't exist. Make it with e39g draft first.`);
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && !(Number.isInteger(port) && port >= 1 && port <= 65535))
    throw new UsageError(`--port must be a whole number from 1 to 65535, not "${values.port}".`);
  let server: Awaited<ReturnType<typeof startEditor>>;
  try {
    server = await startEditor({ file, port });
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "EADDRINUSE")
      throw new UsageError(`Port ${port} is already in use. Pick another with --port, or leave it out to use a free one.`);
    throw err;
  }
  console.log(`Editing ${file} at ${server.url}\nChanges save to the file as you go. Press Ctrl+C to stop.`);
  if (!values["no-browser"]) openBrowser(server.url);
  await new Promise<void>((done) =>
    process.once("SIGINT", () => {
      void server.close().then(done);
    }),
  );
}

async function cmdRender(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      svg: { type: "boolean" },
      png: { type: "boolean" },
      scale: { type: "string" },
      dark: { type: "boolean" },
      chrome: { type: "string" },
    },
  });
  const [file] = positionals;
  if (!file) throw new UsageError("Name the drawing: e39g render <drawing.excalidraw>");
  if (!(await exists(file))) throw new UsageError(`${file} doesn't exist.`);
  if (values.svg && values.png) throw new UsageError("Pick one of --png and --svg.");
  const format = values.svg || (!values.png && values.out?.toLowerCase().endsWith(".svg")) ? "svg" : "png";
  const scale = values.scale === undefined ? 2 : Number(values.scale);
  if (!(scale > 0 && scale <= 8)) throw new UsageError(`--scale must be a number above 0 and at most 8, not "${values.scale}".`);
  const out = values.out ?? sibling(file, `.${format}`);
  try {
    const warning = await renderToFile({ file, out, format, scale, theme: values.dark ? "dark" : "light", chrome: values.chrome });
    if (warning) console.error(warning);
  } catch (err) {
    if (err instanceof ExcalidrawCliError) throw new UsageError(err.message);
    throw err;
  }
  console.log(`Wrote ${out}.`);
}

/** List the drawing's layout problems. Resolves with the exit code: 1 when any of them is an error. */
async function cmdCheck(args: string[]): Promise<number> {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { json: { type: "boolean" }, chrome: { type: "string" } } });
  const [file] = positionals;
  if (!file) throw new UsageError("Name the drawing: e39g check <drawing.excalidraw>");
  let issues: Awaited<ReturnType<typeof checkDrawing>>;
  try {
    issues = await checkDrawing({ file, scene: await readJson(file), chrome: values.chrome });
  } catch (err) {
    // Exit code 1 means the drawing has problems, so a file that can't be read mustn't use it.
    if (err instanceof ExcalidrawCliError || err instanceof BoardFileError) throw new UsageError(err.message);
    throw err;
  }
  if (values.json) console.log(JSON.stringify({ issues }, null, 2));
  else if (issues.length === 0) console.log("No layout problems.");
  else console.log(["Layout problems:", ...issues.map((i) => `- ${i.severity === "error" ? "Error" : "Warning"}: ${i.message}`)].join("\n"));
  return issues.some((i) => i.severity === "error") ? 1 : 0;
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "new":
        await cmdNew(rest);
        break;
      case "draft":
        await cmdDraft(rest);
        break;
      case "read":
        await cmdRead(rest);
        break;
      case "open":
        await cmdOpen(rest);
        break;
      case "render":
        await cmdRender(rest);
        break;
      case "check":
        return await cmdCheck(rest);
      case "schema": {
        const [template = "kanban"] = rest;
        if (!TEMPLATES.includes(template as Template)) throw new UsageError(`Unknown template "${template}". Pick one of ${TEMPLATES.join(", ")}.`);
        console.log(JSON.stringify(template === "dependencies" ? dependenciesJsonSchema() : template === "impact-urgency" ? impactUrgencyJsonSchema() : template === "gantt" ? ganttJsonSchema() : kanbanJsonSchema(), null, 2));
        break;
      }
      case "--version":
      case "-v":
      case "version":
        console.log(VERSION);
        break;
      case undefined:
      case "help":
      case "--help":
      case "-h":
        console.log(HELP);
        break;
      default:
        throw new UsageError(`Unknown command "${command}".\n\n${HELP}`);
    }
    return 0;
  } catch (err) {
    if (err instanceof UsageError || err instanceof BoardFileError) {
      console.error(err.message);
      return err instanceof UsageError ? 2 : 1;
    }
    if (err instanceof Error && "code" in err && err.code?.toString().startsWith("ERR_PARSE_ARGS")) {
      console.error(err.message);
      return 2;
    }
    throw err;
  }
}

