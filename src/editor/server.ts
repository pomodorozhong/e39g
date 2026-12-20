import { randomBytes } from "node:crypto";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The built editor page, next to this file after `npm run build`. */
export const DEFAULT_APP_DIR = fileURLToPath(new URL("../editor-app/", import.meta.url));

const MAX_BODY = 64 * 1024 * 1024;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

export interface EditorServer {
  url: string;
  port: number;
  token: string;
  close(): Promise<void>;
}

/**
 * Serve the local editor for one drawing. It listens on 127.0.0.1 only,
 * and only a request carrying the random token can read or write the file,
 * and only that one file.
 */
export interface RenderResult {
  /** The image, or the page's error message when `error` is true. */
  body: Buffer;
  type: string;
  error: boolean;
}

export async function startEditor(options: {
  file: string;
  port?: number;
  appDir?: string;
  /** Render mode: accept one picture of the drawing from the render page (see `e39g render`). */
  onRender?: (result: RenderResult) => void;
}): Promise<EditorServer> {
  const file = resolve(options.file);
  const appDir = resolve(options.appDir ?? DEFAULT_APP_DIR);
  const token = randomBytes(24).toString("base64url");
  let port = 0;

  const version = async () => {
    const s = await stat(file);
    return `${s.mtimeMs}-${s.size}`;
  };

  const send = (res: ServerResponse, status: number, body: string | Buffer, type = "text/plain; charset=utf-8", headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers });
    res.end(body);
  };

  const readBody = (req: IncomingMessage) =>
    new Promise<Buffer>((ok, fail) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) {
          fail(new Error("too large"));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => ok(Buffer.concat(chunks)));
      req.on("error", fail);
    });

  const server = createServer(async (req, res) => {
    try {
      // Refuse requests whose Host isn't this server, so other sites can't reach it through DNS tricks.
      const host = req.headers.host ?? "";
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, "Forbidden");
      const url = new URL(req.url ?? "/", `http://${host}`);

      if (url.pathname === "/api/scene") {
        if (req.headers["x-e39g-token"] !== token) return send(res, 403, "Forbidden");
        if (req.method === "GET") {
          const body = await readFile(file, "utf8");
          return send(res, 200, body, "application/json", { etag: await version(), "x-e39g-name": encodeURIComponent(basename(file)) });
        }
        if (req.method === "PUT") {
          const current = await version();
          if (req.headers["if-match"] && req.headers["if-match"] !== current)
            return send(res, 409, "The file changed on disk since the editor loaded it.");
          const body = (await readBody(req)).toString("utf8");
          let parsed: unknown;
          try {
            parsed = JSON.parse(body);
          } catch {
            return send(res, 400, "Not JSON.");
          }
          if (!parsed || (parsed as { type?: unknown }).type !== "excalidraw") return send(res, 400, "Not an Excalidraw file.");
          const temp = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
          await writeFile(temp, body.endsWith("\n") ? body : `${body}\n`);
          await rename(temp, file);
          return send(res, 200, "Saved.", "text/plain; charset=utf-8", { etag: await version() });
        }
        return send(res, 405, "Method not allowed");
      }

      if (url.pathname === "/api/render") {
        if (!options.onRender || req.headers["x-e39g-token"] !== token) return send(res, 403, "Forbidden");
        if (req.method !== "POST") return send(res, 405, "Method not allowed");
        const body = await readBody(req);
        options.onRender({ body, type: String(req.headers["content-type"] ?? ""), error: req.headers["x-e39g-render-error"] === "1" });
        return send(res, 200, "Received.");
      }

      if (req.method !== "GET") return send(res, 405, "Method not allowed");
      const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
      const path = resolve(appDir, rel);
      if (path !== appDir && !path.startsWith(appDir + sep)) return send(res, 403, "Forbidden");
      try {
        return send(res, 200, await readFile(path), TYPES[extname(path)] ?? "application/octet-stream");
      } catch {
        return send(res, 404, "Not found");
      }
    } catch (err) {
      return send(res, 500, err instanceof Error ? err.message : "Error");
    }
  });

  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(options.port ?? 0, "127.0.0.1", () => ok());
  });
  const address = server.address();
  port = typeof address === "object" && address ? address.port : 0;

  return {
    url: `http://127.0.0.1:${port}/#token=${token}`,
    port,
    token,
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}
