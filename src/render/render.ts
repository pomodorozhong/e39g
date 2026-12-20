import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { startEditor, type RenderResult } from "../editor/server.js";

export type RenderFormat = "png" | "svg";

export class RenderError extends Error {}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/** Where Chrome or Chromium usually lives, in the order to try. */
function candidates(): string[] {
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"];
  const onPath = (process.env.PATH ?? "").split(delimiter).filter(Boolean).flatMap((dir) => names.map((n) => join(dir, n)));
  if (process.platform === "darwin")
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      `${process.env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
      ...onPath,
    ];
  if (process.platform === "win32") {
    const roots = [process.env["PROGRAMFILES"], process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean) as string[];
    return roots.map((r) => join(r, "Google", "Chrome", "Application", "chrome.exe"));
  }
  return onPath;
}

/** Find a Chrome or Chromium to render with: the one given with `--chrome`, else the first in the usual places. */
export async function findChrome(explicit?: string): Promise<string | undefined> {
  if (explicit) {
    if (!(await exists(explicit))) throw new RenderError(`No browser at ${explicit}.`);
    return explicit;
  }
  for (const path of candidates()) if (await exists(path)) return path;
  return undefined;
}

/**
 * Draw a picture of an Excalidraw file with Excalidraw's own export, by opening
 * e39g's render page in headless Chrome. Resolves with the image.
 */
export async function renderDrawing(options: {
  file: string;
  format: RenderFormat;
  scale?: number;
  theme?: "light" | "dark";
  chrome?: string;
  appDir?: string;
  timeoutMs?: number;
}): Promise<Buffer> {
  const chrome = await findChrome(options.chrome);
  if (!chrome)
    throw new RenderError("e39g render needs Google Chrome or Chromium, and found neither. Install one, or point to it with --chrome <path>.");

  let settle!: (r: RenderResult) => void;
  const result = new Promise<RenderResult>((ok) => (settle = ok));
  const server = await startEditor({ file: options.file, appDir: options.appDir, onRender: (r) => settle(r) });
  const profile = await mkdtemp(join(tmpdir(), "e39g-chrome-"));
  const hash = new URLSearchParams({ token: server.token, format: options.format, scale: String(options.scale ?? 2), theme: options.theme ?? "light" });
  const url = `http://127.0.0.1:${server.port}/render.html#${hash}`;
  const browser = spawn(
    chrome,
    ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-crash-reporter", "--disable-breakpad", `--user-data-dir=${profile}`, url],
    // Its own process group, so stopping it stops the helper processes it starts too.
    { stdio: "ignore", detached: GROUPS },
  );
  const exited = new Promise<never>((_, fail) => {
    browser.once("error", (err) => fail(new RenderError(`Couldn't start ${chrome}: ${err.message}`)));
    browser.once("exit", (code) => fail(new RenderError(`The browser quit (exit code ${code}) before the picture was ready.`)));
  });
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new RenderError(`The picture wasn't ready after ${(options.timeoutMs ?? 60_000) / 1000} s.`)), options.timeoutMs ?? 60_000);
  });
  try {
    const r = await Promise.race([result, exited, timeout]);
    if (r.error) throw new RenderError(`Excalidraw couldn't draw the picture: ${r.body.toString("utf8")}`);
    return r.body;
  } finally {
    clearTimeout(timer);
    browser.removeAllListeners("exit");
    // Chrome writes to its profile while it shuts down, so wait for it to quit before removing the profile.
    await stop(browser);
    await server.close();
    await removeProfile(profile);
  }
}

/** Whether the browser can be started in a process group of its own and stopped as a whole. */
const GROUPS = process.platform !== "win32";

/** Send a signal to the browser and, where it has its own process group, to every process in it. */
function signal(browser: ChildProcess, sig: NodeJS.Signals): void {
  try {
    if (GROUPS && browser.pid !== undefined) process.kill(-browser.pid, sig);
    else browser.kill(sig);
  } catch {
    // Already gone.
  }
}

/**
 * Remove the browser profile. A helper process can still write to it for a moment after the
 * browser quits, which makes a removal fail or leaves new files behind, so try until it's gone.
 */
async function removeProfile(profile: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await rm(profile, { recursive: true, force: true }).catch(() => {});
    if (!(await access(profile).then(() => true, () => false))) return;
    await new Promise((wait) => setTimeout(wait, 250));
  }
}

/** Ask the browser to quit and wait until it has, forcing it after a few seconds. */
async function stop(browser: ChildProcess): Promise<void> {
  if (browser.pid !== undefined && browser.exitCode === null && browser.signalCode === null)
    await new Promise<void>((done) => {
      const force = setTimeout(() => signal(browser, "SIGKILL"), 5_000);
      const giveUp = setTimeout(done, 10_000);
      browser.once("exit", () => {
        clearTimeout(force);
        clearTimeout(giveUp);
        done();
      });
      signal(browser, "SIGTERM");
    });
  // Helper processes left after the browser itself quit would keep writing to its profile.
  signal(browser, "SIGKILL");
}

export async function renderToFile(options: Parameters<typeof renderDrawing>[0] & { out: string }): Promise<void> {
  await writeFile(options.out, await renderDrawing(options));
}
