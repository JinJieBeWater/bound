import * as Schema from "effect/Schema";

/** A saved state of one document (all its texts). */
export const Version = Schema.Struct({
  id: Schema.Number,
  at: Schema.String,
  /** The agent whose change this was; null for the writer. */
  author: Schema.NullOr(Schema.String),
  words: Schema.Number,
  /** Words gained since the version before it. */
  delta: Schema.Number,
});
export type Version = typeof Version.Type;

/** A version's id, or null for the text as it is now. */
export const VersionRef = Schema.NullOr(Schema.Number);

export const DiffSegment = Schema.Struct({
  kind: Schema.Literals(["same", "added", "removed"]),
  text: Schema.String,
});
export type DiffSegment = typeof DiffSegment.Type;

export class VersionNotFound extends Schema.TaggedError<VersionNotFound>()("VersionNotFound", {
  doc: Schema.String,
  version: Schema.Number,
}) {}
