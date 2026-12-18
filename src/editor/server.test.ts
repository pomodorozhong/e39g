import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { startEditor, type EditorServer } from "./server.js";

let dir: string;
let file: string;
let server: EditorServer;

function call(path: string, options: { method?: string; headers?: Record<string, string>; body?: string; host?: string } = {}) {
  return new Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }>((ok, fail) => {
    const req = request(
      { host: "127.0.0.1", port: server.port, path, method: options.method ?? "GET", headers: { host: options.host ?? `127.0.0.1:${server.port}`, ...options.headers } },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => ok({ status: res.statusCode ?? 0, body, headers: res.headers }));
      },
    );
    req.on("error", fail);
    req.end(options.body);
  });
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "e39g-server-"));
  file = join(dir, "board.excalidraw");
  await writeFile(file, JSON.stringify({ type: "excalidraw", version: 2, elements: [] }));
  const app = join(dir, "app");
  await mkdir(app);
  await writeFile(join(app, "index.html"), "<p>editor</p>");
  await writeFile(join(dir, "secret.txt"), "secret");
  server = await startEditor({ file, appDir: app });
});

afterEach(() => server.close());

test("serves the editor page and puts the token in the link's hash", async () => {
  expect((await call("/")).body).toBe("<p>editor</p>");
  expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#token=/);
});

test("reads and saves the drawing with the token", async () => {
  const token = { "x-e39g-token": server.token };
  const got = await call("/api/scene", { headers: token });
  expect(JSON.parse(got.body).type).toBe("excalidraw");
  const saved = await call("/api/scene", {
    method: "PUT",
    headers: { ...token, "if-match": String(got.headers.etag) },
    body: JSON.stringify({ type: "excalidraw", elements: [{ id: "a" }] }),
  });
  expect(saved.status).toBe(200);
  expect(JSON.parse(await readFile(file, "utf8")).elements).toEqual([{ id: "a" }]);
});

test("refuses requests without the token or from another host", async () => {
  expect((await call("/api/scene")).status).toBe(403);
  expect((await call("/api/scene", { headers: { "x-e39g-token": "wrong" } })).status).toBe(403);
  expect((await call("/api/scene", { headers: { "x-e39g-token": server.token }, host: "evil.example" })).status).toBe(403);
});

test("refuses to save over a file that changed on disk", async () => {
  const token = { "x-e39g-token": server.token };
  const got = await call("/api/scene", { headers: token });
  await new Promise((r) => setTimeout(r, 20));
  await writeFile(file, JSON.stringify({ type: "excalidraw", elements: [{ id: "from-disk" }] }));
  const saved = await call("/api/scene", { method: "PUT", headers: { ...token, "if-match": String(got.headers.etag) }, body: JSON.stringify({ type: "excalidraw", elements: [] }) });
  expect(saved.status).toBe(409);
  expect(JSON.parse(await readFile(file, "utf8")).elements).toEqual([{ id: "from-disk" }]);
});

test("refuses to save something that isn't an Excalidraw file", async () => {
  const res = await call("/api/scene", { method: "PUT", headers: { "x-e39g-token": server.token }, body: '{"type":"other"}' });
  expect(res.status).toBe(400);
});

test("serves no file outside the editor page's folder", async () => {
  for (const path of ["/../secret.txt", "/%2e%2e/secret.txt"]) expect((await call(path)).body).not.toBe("secret");
  expect((await call("/..%2fsecret.txt")).status).toBe(403);
});

test("takes a rendered picture only in render mode, and only with the token", async () => {
  expect((await call("/api/render", { method: "POST", headers: { "x-e39g-token": server.token }, body: "png" })).status).toBe(403);
  await server.close();
  const got: { body: string; type: string; error: boolean }[] = [];
  server = await startEditor({ file, appDir: join(dir, "app"), onRender: (r) => void got.push({ ...r, body: r.body.toString("utf8") }) });
  expect((await call("/api/render", { method: "POST", body: "png" })).status).toBe(403);
  expect((await call("/api/render", { method: "POST", headers: { "x-e39g-token": server.token, "content-type": "image/png" }, body: "png" })).status).toBe(200);
  expect((await call("/api/render", { method: "POST", headers: { "x-e39g-token": server.token, "x-e39g-render-error": "1" }, body: "boom" })).status).toBe(200);
  expect(got).toEqual([
    { body: "png", type: "image/png", error: false },
    { body: "boom", type: "", error: true },
  ]);
});
