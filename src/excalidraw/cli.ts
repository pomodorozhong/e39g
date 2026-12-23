import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { DEFAULT_APP_DIR } from "../editor/server.js";

/** What Excalidraw's CLI said went wrong. */
export class ExcalidrawCliError extends Error {}

const TIMEOUT_MS = 60_000;

/** The script behind the `excalidraw` command of `@excalidraw/cli`. The package has no API to import, only this command. */
function commandPath(): string {
  const require = createRequire(import.meta.url);
  let manifest: string;
  try {
    manifest = require.resolve("@excalidraw/cli/package.json");
  } catch {
    throw new ExcalidrawCliError("e39g's packages are out of date: @excalidraw/cli isn't installed. Run npm ci in the e39g folder.");
  }
  return join(dirname(manifest), (require(manifest) as { bin: { excalidraw: string } }).bin.excalidraw);
}

/**
 * The CLI's environment. Its hand-drawn Chinese, Japanese and Korean font is a download, but the
 * built editor page comes with the same files, so point it there and nothing needs a network.
 */
export function cliEnv(env: NodeJS.ProcessEnv = process.env, appDir = DEFAULT_APP_DIR): NodeJS.ProcessEnv {
  const fonts = env.EXCALIDRAW_FONTS_URL || (existsSync(join(appDir, "fonts")) ? appDir : undefined);
  return { ...env, EXCALIDRAW_OUTPUT: "json", ...(fonts ? { EXCALIDRAW_FONTS_URL: fonts } : {}) };
}

/** Its error text, in terms of e39g's own options. */
const inOurWords = (text: string) => text.trim().replace(/--browser-path <path>/g, "--chrome <path>");

/**
 * Run one of Excalidraw's local commands (`render` or `check`), which draw with an installed
 * browser and upload nothing. Resolves with its exit code and output, whatever the code is.
 */
export function runExcalidraw(command: "render" | "check", args: string[], options: { browser?: string } = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  const script = commandPath();
  const all = [script, command, ...args, "--timeout", String(TIMEOUT_MS), ...(options.browser ? ["--browser-path", options.browser] : [])];
  return new Promise((ok, fail) => {
    // Piped output also keeps it from checking for updates.
    const child = spawn(process.execPath, all, { stdio: ["ignore", "pipe", "pipe"], env: cliEnv() });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (s: string) => (stdout += s));
    child.stderr.setEncoding("utf8").on("data", (s: string) => (stderr += s));
    child.once("error", (err) => fail(new ExcalidrawCliError(`Couldn't start Excalidraw's CLI: ${err.message}`)));
    child.once("close", (code) => ok({ code: code ?? 1, stdout, stderr: inOurWords(stderr) }));
  });
}
