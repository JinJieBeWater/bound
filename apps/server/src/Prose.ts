import { diffArrays, diffChars as jsDiffChars } from "diff";
import { diff3Merge } from "node-diff3";

const SENTENCE_END = "。！？!?…";
const CLOSERS = "”’」』）)\"'》";

/** Splits text into sentences without losing a character: joined, they are the text again. A line break ends a sentence. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\n") {
      out.push(text.slice(start, i + 1));
      start = i + 1;
      i++;
      continue;
    }
    if (SENTENCE_END.includes(ch)) {
      let end = i + 1;
      while (end < text.length && SENTENCE_END.includes(text[end]!)) end++;
      while (end < text.length && CLOSERS.includes(text[end]!)) end++;
      if (end < text.length && text[end] === "\n") end++;
      out.push(text.slice(start, end));
      start = end;
      i = end;
      continue;
    }
    i++;
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

export type MergeChunk =
  | { readonly _tag: "Ok"; readonly text: string }
  | {
      readonly _tag: "Conflict";
      readonly base: string;
      readonly ours: string;
      readonly theirs: string;
    };

export type MergeResult =
  | { readonly _tag: "Clean"; readonly text: string }
  | { readonly _tag: "Conflict"; readonly chunks: readonly MergeChunk[] };

const atBoundary = (ch: string | undefined) =>
  ch === undefined || ch === "\n" || SENTENCE_END.includes(ch) || CLOSERS.includes(ch);

/**
 * diff3 calls an edit a conflict when the other side only added sentences right before or after the edited ones;
 * such a region merges as the edit plus the additions. Returns nothing for a real conflict.
 */
function besideAdditions(
  o: ReadonlyArray<string>,
  a: ReadonlyArray<string>,
  b: ReadonlyArray<string>,
) {
  const base = o.join("");
  if (base === "") return undefined;
  /** What `side` added before and after the base, when that is all it did. */
  const added = (side: string) => {
    if (
      side.length > base.length &&
      side.startsWith(base) &&
      (atBoundary(base.at(-1)) || side[base.length] === "\n")
    ) {
      return { before: "", after: side.slice(base.length) };
    }
    if (side.length > base.length && side.endsWith(base) && atBoundary(side.at(-base.length - 1))) {
      return { before: side.slice(0, -base.length), after: "" };
    }
    return undefined;
  };
  const [ours, theirs] = [a.join(""), b.join("")];
  const fromOurs = added(ours);
  const fromTheirs = added(theirs);
  if ((fromOurs === undefined) === (fromTheirs === undefined)) return undefined;
  const { before, after } = (fromOurs ?? fromTheirs)!;
  return [before + (fromOurs ? theirs : ours) + after];
}

/** Three-way merge by sentence: edits to different sentences of one paragraph merge cleanly. */
export function merge3(base: string, ours: string, theirs: string): MergeResult {
  const regions = diff3Merge(splitSentences(ours), splitSentences(base), splitSentences(theirs), {
    excludeFalseConflicts: true,
  });
  const chunks: MergeChunk[] = [];
  for (const region of regions) {
    const resolved =
      region.conflict && besideAdditions(region.conflict.o, region.conflict.a, region.conflict.b);
    if (region.ok || resolved) {
      const text = (region.ok ?? resolved!).join("");
      const last = chunks.at(-1);
      if (last?._tag === "Ok") chunks[chunks.length - 1] = { _tag: "Ok", text: last.text + text };
      else chunks.push({ _tag: "Ok", text });
    } else {
      const { a, o, b } = region.conflict;
      chunks.push({ _tag: "Conflict", base: o.join(""), ours: a.join(""), theirs: b.join("") });
    }
  }
  return chunks.some((c) => c._tag === "Conflict")
    ? { _tag: "Conflict", chunks }
    : { _tag: "Clean", text: chunks.map((c) => (c._tag === "Ok" ? c.text : "")).join("") };
}

export interface DiffSegment {
  readonly kind: "same" | "added" | "removed";
  readonly text: string;
}

export function diffChars(from: string, to: string): DiffSegment[] {
  return jsDiffChars(from, to).map((change) => ({
    kind: change.added ? "added" : change.removed ? "removed" : "same",
    text: change.value,
  }));
}

/** A run of changed paragraphs (lines): lines [fromStart, fromEnd) of `from` become lines [toStart, toEnd) of `to`. */
export interface Hunk {
  readonly fromStart: number;
  readonly fromEnd: number;
  readonly toStart: number;
  readonly toEnd: number;
  readonly fromText: string;
  readonly toText: string;
}

export function paragraphHunks(from: string, to: string): Hunk[] {
  const fromLines = from.split("\n");
  const toLines = to.split("\n");
  const hunks: Hunk[] = [];
  let fi = 0;
  let ti = 0;
  let open: { fromStart: number; toStart: number } | undefined;
  const close = () => {
    if (!open) return;
    hunks.push({
      fromStart: open.fromStart,
      fromEnd: fi,
      toStart: open.toStart,
      toEnd: ti,
      fromText: fromLines.slice(open.fromStart, fi).join("\n"),
      toText: toLines.slice(open.toStart, ti).join("\n"),
    });
    open = undefined;
  };
  for (const change of diffArrays(fromLines, toLines)) {
    const n = change.count ?? change.value.length;
    if (!change.added && !change.removed) {
      close();
      fi += n;
      ti += n;
      continue;
    }
    open ??= { fromStart: fi, toStart: ti };
    if (change.removed) fi += n;
    else ti += n;
  }
  close();
  return hunks;
}

/** Replaces the hunk's lines in `text`; `text` must still have the hunk's `fromText` at `fromStart`. */
export function applyHunk(text: string, hunk: Hunk): string {
  const lines = text.split("\n");
  const replacement = hunk.toEnd > hunk.toStart ? hunk.toText.split("\n") : [];
  lines.splice(hunk.fromStart, hunk.fromEnd - hunk.fromStart, ...replacement);
  return lines.join("\n");
}

const MARKDOWN_MARKERS = /^(\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+))|[*_`~]/gm;
// A Han character, or a run of letters and digits; `'`, `’` and `.` inside a run keep `don't` and `3.14` one word.
const WORD =
  /\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}])+(?:['’.](?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}])+)*/gu;

/** Words as web-novel platforms count them: each Han character, plus each other word (a number, a Latin word). Markdown markers do not count. */
export function countWords(text: string): number {
  let count = 0;
  const plain = text.replace(MARKDOWN_MARKERS, "");
  WORD.lastIndex = 0;
  while (WORD.exec(plain) !== null) count++;
  return count;
}
