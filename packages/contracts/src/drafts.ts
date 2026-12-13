import * as Schema from "effect/Schema";
import { DiffSegment, Hunk } from "./history.ts";

/** An agent's proposal: a `draft/<agent>-<task>` branch. */
export const Draft = Schema.Struct({
  branch: Schema.String,
  agent: Schema.String,
  task: Schema.String,
  /** Where the draft forked from the book's main line. */
  base: Schema.String,
  head: Schema.String,
});
export type Draft = typeof Draft.Type;

export const ChangeState = Schema.Literals(["open", "accepted", "rejected", "stale"]);
export type ChangeState = typeof ChangeState.Type;

/** One run of changed paragraphs in a file, accepted or rejected on its own. */
export const DraftChange = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  hunk: Hunk,
  diff: Schema.Array(DiffSegment),
  state: ChangeState,
});
export type DraftChange = typeof DraftChange.Type;

export const DraftFile = Schema.Struct({
  path: Schema.String,
  /** `unsupported`: structure changes (new, deleted or renamed chapters, book.json) that cannot be merged one by one. */
  kind: Schema.Literals(["modify", "add", "unsupported"]),
  reason: Schema.optional(Schema.String),
  changes: Schema.Array(DraftChange),
});
export type DraftFile = typeof DraftFile.Type;

export const DraftReview = Schema.Struct({
  draft: Draft,
  files: Schema.Array(DraftFile),
  /** Every change was handled: the merge was committed and the branch and worktree removed. */
  finished: Schema.Boolean,
});
export type DraftReview = typeof DraftReview.Type;

export class DraftNotFound extends Schema.TaggedError<DraftNotFound>()("DraftNotFound", { branch: Schema.String }) {}
export class ChangeNotFound extends Schema.TaggedError<ChangeNotFound>()("ChangeNotFound", { id: Schema.String }) {}
