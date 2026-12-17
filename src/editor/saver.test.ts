import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Saver, type Status } from "./app/saver.js";

describe("the editor's saver", () => {
  let status: Status;
  let writes: string[];
  let finishWrite: (() => void) | undefined;
  let saver: Saver;

  beforeEach(() => {
    vi.useFakeTimers();
    status = { kind: "saved" };
    writes = [];
    saver = new Saver({
      delay: 600,
      onStatus: (update) => (status = update(status)),
      write: (body) =>
        new Promise<void>((done) => {
          writes.push(body);
          finishWrite = done;
        }),
    });
    saver.baseline("loaded");
  });
  afterEach(() => vi.useRealTimers());

  test("counts an edit still waiting on the save delay as unsaved, so closing the page asks first", async () => {
    saver.change(() => "edited");
    expect(saver.hasUnsavedWork()).toBe(true);
    expect(writes).toEqual([]);

    await vi.advanceTimersByTimeAsync(600);
    expect(writes).toEqual(["edited"]);
    expect(status).toEqual({ kind: "saving" });
    expect(saver.hasUnsavedWork()).toBe(true);

    finishWrite!();
    await vi.advanceTimersByTimeAsync(0);
    expect(status).toEqual({ kind: "saved" });
    expect(saver.hasUnsavedWork()).toBe(false);
  });

  test("saves a burst of edits once, after the last one", async () => {
    saver.change(() => "one");
    await vi.advanceTimersByTimeAsync(300);
    saver.change(() => "two");
    await vi.advanceTimersByTimeAsync(599);
    expect(writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(writes).toEqual(["two"]);
  });

  test("doesn't save when nothing changed, and then has nothing unsaved", async () => {
    saver.change(() => "loaded");
    await vi.advanceTimersByTimeAsync(600);
    expect(writes).toEqual([]);
    expect(saver.hasUnsavedWork()).toBe(false);
  });

  test("an edit made during a save is saved after it", async () => {
    saver.change(() => "first");
    await vi.advanceTimersByTimeAsync(600);
    saver.change(() => "second");
    await vi.advanceTimersByTimeAsync(600);
    expect(writes).toEqual(["first"]);
    expect(saver.hasUnsavedWork()).toBe(true);
    finishWrite!();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toEqual(["first", "second"]);
    finishWrite!();
    await vi.advanceTimersByTimeAsync(0);
    expect(status).toEqual({ kind: "saved" });
  });

  test("a failed save shows its error and keeps showing it", async () => {
    saver = new Saver({ delay: 600, onStatus: (update) => (status = update(status)), write: () => Promise.reject(new Error("The file changed on disk.")) });
    saver.baseline("loaded");
    saver.change(() => "edited");
    await vi.advanceTimersByTimeAsync(600);
    expect(status).toEqual({ kind: "error", message: "The file changed on disk." });
    saver.change(() => "edited again");
    await vi.advanceTimersByTimeAsync(600);
    expect(status).toEqual({ kind: "error", message: "The file changed on disk." });
  });
});
