import * as Schema from "effect/Schema";
import { DiffSegment } from "./history.ts";
import { TextPart } from "./manuscript.ts";

/** An agent's proposal. The writer sees it once the agent submits it; after that the agent can no longer change it. */
export const Draft = Schema.Struct({
  id: Schema.String,
  agent: Schema.String,
  task: Schema.String,
  /** What the agent says about it, including structure changes it asks the writer to make. */
  note: Schema.String,
  createdAt: Schema.String,
  submitted: Schema.Boolean,
  /** Every change in it was accepted, rejected or went stale. */
  closed: Schema.Boolean,
});
export type Draft = typeof Draft.Type;

export const ChangeState = Schema.Literals(["open", "accepted", "rejected", "stale"]);
export type ChangeState = typeof ChangeState.Type;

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

/** One change of a draft, accepted or rejected on its own. */
export const DraftChange = Schema.Union([
  /** A run of changed paragraphs in one text. */
  Schema.TaggedStruct("Edit", {
    id: Schema.String,
    doc: Schema.String,
    part: TextPart,
    hunk: Hunk,
    diff: Schema.Array(DiffSegment),
    state: ChangeState,
  }),
  /** A new chapter, to go right after chapter `after`. */
  Schema.TaggedStruct("NewChapter", {
    id: Schema.String,
    after: Schema.String,
    title: Schema.String,
    outline: Schema.String,
    text: Schema.String,
    state: ChangeState,
  }),
  Schema.TaggedStruct("NewLore", {
    id: Schema.String,
    name: Schema.String,
    category: Schema.String,
    aliases: Schema.Array(Schema.String),
    text: Schema.String,
    state: ChangeState,
  }),
]);
export type DraftChange = typeof DraftChange.Type;

export const DraftReview = Schema.Struct({ draft: Draft, changes: Schema.Array(DraftChange) });
export type DraftReview = typeof DraftReview.Type;

export class DraftNotFound extends Schema.TaggedError<DraftNotFound>()("DraftNotFound", {
  id: Schema.String,
}) {}
export class ChangeNotFound extends Schema.TaggedError<ChangeNotFound>()("ChangeNotFound", {
  id: Schema.String,
}) {}
/** A submitted draft is the writer's to review; the agent starts another one. */
export class DraftSubmitted extends Schema.TaggedError<DraftSubmitted>()("DraftSubmitted", {
  id: Schema.String,
}) {}
/** An agent's edit whose `old` text is not in the text exactly once. */
export class EditNotApplicable extends Schema.TaggedError<EditNotApplicable>()(
  "EditNotApplicable",
  { reason: Schema.String },
) {}
