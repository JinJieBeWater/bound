import * as Schema from "effect/Schema";
import { DocumentPart } from "./book.ts";

/** A Markdown file of the book, relative to its folder, and the part an edit touches. */
export const DocumentRef = Schema.Struct({
  path: Schema.String,
  part: DocumentPart,
});
export type DocumentRef = typeof DocumentRef.Type;

/** An edit: `base` is the text the edit started from, `text` what it became. */
export const ApplyChangeInput = Schema.Struct({
  path: Schema.String,
  part: DocumentPart,
  base: Schema.String,
  text: Schema.String,
});
export type ApplyChangeInput = typeof ApplyChangeInput.Type;

export const MergeChunk = Schema.Union([
  Schema.TaggedStruct("Ok", { text: Schema.String }),
  Schema.TaggedStruct("Conflict", { base: Schema.String, ours: Schema.String, theirs: Schema.String }),
]);
export type MergeChunk = typeof MergeChunk.Type;

/**
 * `Saved`: the part now reads `text` (the edit, merged with changes made elsewhere).
 * `Conflict`: the same sentences changed elsewhere; nothing was written. In each conflict chunk
 * `ours` is the file on disk and `theirs` is the edit; `disk` is the part as it is on disk.
 */
export const ApplyResult = Schema.Union([
  Schema.TaggedStruct("Saved", { text: Schema.String }),
  Schema.TaggedStruct("Conflict", { chunks: Schema.Array(MergeChunk), disk: Schema.String }),
]);
export type ApplyResult = typeof ApplyResult.Type;

export class InvalidPath extends Schema.TaggedError<InvalidPath>()("InvalidPath", {
  path: Schema.String,
  reason: Schema.String,
}) {}
