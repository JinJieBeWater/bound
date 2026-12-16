/** How a text is saved: `base` is the text the edit started from; the server answers with the text it now holds. */
export type Save = (base: string, text: string) => Promise<string>;

// Saves waiting on a pause in typing, run at once by `finishSaves`.
const waiting = new Set<() => Promise<void>>();

/** Runs every save still waiting on a pause: before the book closes, another opens, or the app quits. */
export async function finishSaves(): Promise<void> {
  await Promise.all([...waiting].map((run) => run()));
}

/** A save that waits until typing pauses for `delay` ms; each call replaces the one waiting. */
export function debounced(delay = 400) {
  let timer: number | undefined;
  let job: (() => Promise<void>) | undefined;
  return (save: () => Promise<unknown>) => {
    clearTimeout(timer);
    if (job !== undefined) waiting.delete(job);
    const run = async () => {
      clearTimeout(timer);
      waiting.delete(run);
      if (job === run) job = undefined;
      await save().catch((error: unknown) => console.error("保存失败", error));
    };
    job = run;
    waiting.add(run);
    timer = setTimeout(() => void run(), delay);
  };
}

/**
 * One text the writer edits while the server holds it. Edits save after a pause; while one is saving, newer edits
 * wait for its answer and then save against it. A text the server changed from elsewhere (an accepted draft, a
 * restore) replaces what is shown only while nothing typed is unsaved: an unsaved edit is merged by the server.
 * A save that fails is tried again when the writer types or the app finishes its saves, not in a loop.
 */
export class TextSync {
  /** The text the unsaved edits started from: the last the server confirmed, or what was sent while it merged. */
  private base: string;
  private shown: string;
  private saving: Promise<void> | undefined;
  private timer: number | undefined;
  private failures = 0;
  private readonly finish = () => this.flush();

  constructor(
    initial: string,
    private readonly save: Save,
    /** Shows a text the writer did not type (a merge, a change from elsewhere). */
    private readonly show: (text: string) => void,
    private readonly delay = 400,
    /** How many saves in a row failed, after each that did and once one works again (0): what is shown is not saved. */
    private readonly onFailed: (failures: number) => void = () => {},
  ) {
    this.base = initial;
    this.shown = initial;
  }

  get text() {
    return this.shown;
  }

  /** The writer typed: `text` is what the editor shows now. */
  edit(text: string) {
    this.shown = text;
    waiting.add(this.finish);
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /** The server's text now (a watch value). */
  remote(text: string) {
    if (text === this.base) return;
    if (this.shown !== this.base || this.saving !== undefined) return;
    this.base = text;
    this.shown = text;
    this.show(text);
  }

  /** Saves what is unsaved now; resolves once the server holds it, or the save failed. */
  async flush(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    while (this.saving !== undefined) await this.saving;
    if (this.shown === this.base) return void waiting.delete(this.finish);
    const sent = this.shown;
    let ok = true;
    this.saving = this.save(this.base, sent).then(
      (saved) => {
        // Typed meanwhile: the next save carries only that typing, so a merged change from elsewhere stays.
        this.base = this.shown === sent ? saved : sent;
        if (this.shown === sent && saved !== sent) {
          this.shown = saved;
          this.show(saved);
        }
      },
      (error: unknown) => {
        ok = false;
        console.error("保存失败", error);
      },
    );
    await this.saving;
    this.saving = undefined;
    if (!ok || this.failures > 0) {
      this.failures = ok ? 0 : this.failures + 1;
      this.onFailed(this.failures);
    }
    if (!ok) return;
    if (this.shown !== this.base) return this.flush();
    waiting.delete(this.finish);
  }
}
