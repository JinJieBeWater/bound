import { signal } from "nsh";

/** A stretch of text: a hit, or a selection (`from` equal to `to` for a caret). */
export interface Range {
  from: number;
  to: number;
}

/**
 * The hit to go to from `selection`: with `by` 1 the first that starts at or after its end, with -1 the last that ends
 * at or before its start, both wrapping round; with 0 (the word just changed) the first at or after its start, so the
 * hit already selected stays while it still matches.
 */
export function pick(
  hits: ReadonlyArray<Range>,
  selection: Range,
  by: 1 | -1 | 0,
): Range | undefined {
  if (by === -1) return hits.findLast((h) => h.to <= selection.from) ?? hits.at(-1);
  const after = by === 1 ? selection.to : selection.from;
  return hits.find((h) => h.from >= after) ?? hits[0];
}

/** Where `query` is in `text`, ignoring case, one hit after another. */
export function findAll(text: string, query: string): Range[] {
  if (query === "") return [];
  const hay = text.toLowerCase();
  const needle = query.toLowerCase();
  const hits: Range[] = [];
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
    hits.push({ from: at, to: at + needle.length });
  }
  return hits;
}

/**
 * A paragraph's `segments`, the paragraph starting at `start` in the text, cut where hits begin and end: each piece
 * says whether it lies in a hit, and whether that hit is `current`.
 */
export function cut<S extends { readonly text: string }>(
  segments: ReadonlyArray<S>,
  start: number,
  hits: ReadonlyArray<Range>,
  current: Range | undefined,
): Array<S & { hit?: "hit" | "current" }> {
  const pieces: Array<S & { hit?: "hit" | "current" }> = [];
  let at = start;
  for (const segment of segments) {
    const end = at + segment.text.length;
    const edges = [
      at,
      ...hits.flatMap((h) => [h.from, h.to]).filter((p) => p > at && p < end),
      end,
    ].sort((a, b) => a - b);
    for (let i = 0; i + 1 < edges.length; i++) {
      const [from, to] = [edges[i]!, edges[i + 1]!];
      if (from === to) continue;
      const hit = hits.find((h) => h.from <= from && from < h.to);
      const text = segment.text.slice(from - at, to - at);
      pieces.push(
        hit === undefined
          ? { ...segment, text }
          : {
              ...segment,
              text,
              hit: hit.from === current?.from && hit.to === current?.to ? "current" : "hit",
            },
      );
    }
    at = end;
  }
  return pieces;
}

/** What the page with the text being read gives the find bar: what is selected (to fill the bar) and a step. */
export interface Findable {
  selected: () => string;
  step: (by: 1 | -1) => void;
}

/**
 * ⌘F in the chapter or its history: the word last looked for (kept when the bar closes, for ⌘G) and whether the bar
 * is open. `opened` counts the times ⌘F was pressed while it is, so an open bar takes the keys again; 0 is closed.
 */
export function createFind() {
  const query = signal("");
  const opened = signal(0);
  // The pages showing, the top one taking ⌘F: the history over the chapter.
  const pages = signal<ReadonlyArray<Findable>>([]);
  const page = () => pages().at(-1);
  return {
    query,
    opened,
    open() {
      const top = page();
      if (top === undefined) return;
      const selected = top.selected();
      if (selected !== "" && !selected.includes("\n")) query.set(selected);
      opened.update((n) => n + 1);
    },
    close: () => opened.set(0),
    step(by: 1 | -1) {
      if (query() !== "") page()?.step(by);
    },
    /** The page now showing takes ⌘F until `detach` gives it back to the page under it; the bar starts closed on it
     * and closes as it goes. Its `opened` is the bar's while it is on top, 0 under another. */
    attach(findable: Findable) {
      pages.update((all) => [...all, findable]);
      opened.set(0);
      return {
        opened: () => (page() === findable ? opened() : 0),
        detach() {
          if (page() === findable) opened.set(0);
          pages.update((all) => all.filter((p) => p !== findable));
        },
      };
    },
  };
}

export type Find = ReturnType<typeof createFind>;
