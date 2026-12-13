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

/**
 * The part now reads `text`: the edit merged by sentence with the file as it is now. Where the same
 * sentence changed on disk too, the edit's wins and the disk's is committed first as `外部改动`.
 */
export const ApplyResult = Schema.TaggedStruct("Saved", { text: Schema.String });
export type ApplyResult = typeof ApplyResult.Type;

export class InvalidPath extends Schema.TaggedError<InvalidPath>()("InvalidPath", {
  path: Schema.String,
  reason: Schema.String,
}) {}
