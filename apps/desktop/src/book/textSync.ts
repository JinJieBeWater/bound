/** How a text is saved: `base` is the text the edit started from; the server answers with the text it now holds. */
export type Save = (base: string, text: string) => Promise<string>;

/**
 * One text the writer edits while the server holds it. Edits save after a pause; while one is saving, newer edits
 * wait for its answer and then save against it. A text the server changed from elsewhere (an accepted draft, a
 * restore) replaces what is shown only while nothing typed is unsaved: an unsaved edit is merged by the server.
 */
export class TextSync {
  /** The last text the server confirmed. */
  private base: string;
  private shown: string;
  private saving: Promise<void> | undefined;
  private timer: number | undefined;

  constructor(
    initial: string,
    private readonly save: Save,
    /** Shows a text the writer did not type (a merge, a change from elsewhere). */
    private readonly show: (text: string) => void,
    private readonly delay = 400,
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

  /** Saves what is unsaved now; resolves once the server holds it. */
  async flush(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    while (this.saving !== undefined) await this.saving;
    if (this.shown === this.base) return;
    const sent = this.shown;
    this.saving = this.save(this.base, sent).then(
      (saved) => {
        this.base = saved;
        // Nothing typed meanwhile: show the server's text, which differs only after a merge.
        if (this.shown === sent && saved !== sent) {
          this.shown = saved;
          this.show(saved);
        }
      },
      (error: unknown) => console.error("保存失败", error),
    );
    await this.saving;
    this.saving = undefined;
    if (this.shown !== this.base) return this.flush();
  }
}
