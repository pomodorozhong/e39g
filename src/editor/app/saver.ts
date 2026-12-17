/** What the editor shows at its top right. */
export type Status = { kind: "loading" | "saved" | "saving" | "unsaved" } | { kind: "error"; message: string };

export interface SaverOptions {
  /** How long to wait after an edit before saving, so a drag saves once rather than on every step. */
  delay: number;
  /** Write the drawing to the file. Throw to report a failed save. */
  write(body: string): Promise<void>;
  onStatus(update: (current: Status) => Status): void;
}

/**
 * Saves the drawing a little while after each edit, one save at a time, and knows whether any
 * edit is not yet on disk. Kept apart from the page so it can be tested without a browser.
 */
export class Saver {
  private lastSaved: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private waiting = false;
  private pending: string | null = null;
  private saving = false;

  constructor(private readonly options: SaverOptions) {}

  /** Whether the drawing as loaded has been recorded, so later changes count as edits. */
  get hasBaseline() {
    return this.lastSaved !== null;
  }

  /** Record the drawing as loaded. The first change event fires on load, before any edit. */
  baseline(body: string) {
    this.lastSaved = body;
  }

  /** An edit happened. `body` is called once the delay has passed, to get the drawing to save. */
  change(body: () => string) {
    clearTimeout(this.timer);
    this.waiting = true;
    this.timer = setTimeout(() => {
      this.waiting = false;
      const next = body();
      if (next === this.lastSaved) return;
      this.pending = next;
      this.options.onStatus((s) => (s.kind === "error" ? s : { kind: "unsaved" }));
      void this.flush();
    }, this.options.delay);
  }

  /** Whether closing the page now would lose an edit: one waiting on the delay, queued, or being saved. */
  hasUnsavedWork() {
    return this.waiting || this.pending !== null || this.saving;
  }

  private async flush(): Promise<void> {
    if (this.saving || this.pending === null) return;
    const body = this.pending;
    this.pending = null;
    this.saving = true;
    this.options.onStatus(() => ({ kind: "saving" }));
    try {
      await this.options.write(body);
      this.lastSaved = body;
      this.options.onStatus(() => (this.pending === null ? { kind: "saved" } : { kind: "unsaved" }));
    } catch (err) {
      this.options.onStatus(() => ({ kind: "error", message: (err as Error).message }));
      this.saving = false;
      return;
    }
    this.saving = false;
    if (this.pending !== null) void this.flush();
  }
}
