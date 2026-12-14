import * as Schema from "effect/Schema";

export const Version = Schema.Struct({
  sha: Schema.String,
  author: Schema.String,
  email: Schema.String,
  date: Schema.String,
  subject: Schema.String,
  /** The file this version is in: another chapter's for the versions from before a split or merge brought its text here. */
  path: Schema.String,
});
export type Version = typeof Version.Type;

/** A commit sha, or `current` for the file as it is on disk now. */
export const VersionRef = Schema.String;

export const DiffSegment = Schema.Struct({
  kind: Schema.Literals(["same", "added", "removed"]),
  text: Schema.String,
});
export type DiffSegment = typeof DiffSegment.Type;

/** Paragraphs (lines) [fromStart, fromEnd) of one text that become [toStart, toEnd) of another. */
export const Hunk = Schema.Struct({
  fromStart: Schema.Number,
  fromEnd: Schema.Number,
  toStart: Schema.Number,
  toEnd: Schema.Number,
  fromText: Schema.String,
  toText: Schema.String,
});
export type Hunk = typeof Hunk.Type;

/** The text changed since the change was listed; list it again. */
export class StaleChange extends Schema.TaggedError<StaleChange>()("StaleChange", { path: Schema.String }) {}

export class VersionNotFound extends Schema.TaggedError<VersionNotFound>()("VersionNotFound", {
  path: Schema.String,
  sha: Schema.String,
}) {}
