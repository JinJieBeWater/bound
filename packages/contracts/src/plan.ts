import * as Schema from "effect/Schema";

export const PlanChapter = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  /** Its place among the chapters of non-extra volumes; null in an extra volume. */
  number: Schema.NullOr(Schema.Number),
  title: Schema.String,
  outline: Schema.String,
  words: Schema.Number,
  /** Listed in book.json but its file is gone. */
  missing: Schema.Boolean,
});
export type PlanChapter = typeof PlanChapter.Type;

export const PlanVolume = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  /** Its place among non-extra volumes; null for an extra volume. */
  number: Schema.NullOr(Schema.Number),
  title: Schema.String,
  outline: Schema.String,
  extra: Schema.Boolean,
  chapters: Schema.Array(PlanChapter),
});
export type PlanVolume = typeof PlanVolume.Type;

/** A chapter deleted earlier and not back: `sha` is the last version that had it, to restore from. */
export const DeletedChapter = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  title: Schema.String,
  sha: Schema.String,
});
export type DeletedChapter = typeof DeletedChapter.Type;

/** The planning view's data: synopsis, volumes with their outlines, chapters with outlines and word counts. */
export const Plan = Schema.Struct({
  title: Schema.String,
  synopsis: Schema.Struct({ path: Schema.String, text: Schema.String }),
  volumes: Schema.Array(PlanVolume),
  /** Ids of chapter files that book.json does not list (written by another tool). */
  unlisted: Schema.Array(Schema.String),
  /** Restore one from its history, then move it into a volume. */
  deleted: Schema.Array(DeletedChapter),
  words: Schema.Number,
});
export type Plan = typeof Plan.Type;

/** What WatchPlan sends: the whole plan, or one chapter whose text changed (with the book's new total). */
export const PlanUpdate = Schema.Union([
  Schema.TaggedStruct("Full", { plan: Plan }),
  Schema.TaggedStruct("Chapter", { chapter: PlanChapter, words: Schema.Number }),
]);
export type PlanUpdate = typeof PlanUpdate.Type;

export class NotInPlan extends Schema.TaggedError<NotInPlan>()("NotInPlan", { id: Schema.String }) {}
/** The chapter is the last one: no chapter follows it to merge in. */
export class NothingToMerge extends Schema.TaggedError<NothingToMerge>()("NothingToMerge", { id: Schema.String }) {}
export class VolumeNotEmpty extends Schema.TaggedError<VolumeNotEmpty>()("VolumeNotEmpty", { id: Schema.String }) {}
