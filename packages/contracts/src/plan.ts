import * as Schema from "effect/Schema";

export const PlanChapter = Schema.Struct({
  id: Schema.String,
  /** Its place among the chapters of non-extra volumes; null in an extra volume. */
  number: Schema.NullOr(Schema.Number),
  title: Schema.String,
  words: Schema.Number,
});
export type PlanChapter = typeof PlanChapter.Type;

export const PlanVolume = Schema.Struct({
  id: Schema.String,
  /** Its place among non-extra volumes; null for an extra volume (番外). */
  number: Schema.NullOr(Schema.Number),
  title: Schema.String,
  extra: Schema.Boolean,
  chapters: Schema.Array(PlanChapter),
});
export type PlanVolume = typeof PlanVolume.Type;

/** The book's table of contents. Outlines are not in it: read one with WatchDocument when it is shown. */
export const Plan = Schema.Struct({
  title: Schema.String,
  volumes: Schema.Array(PlanVolume),
  words: Schema.Number,
});
export type Plan = typeof Plan.Type;

/** What WatchPlan sends: the whole plan, or one chapter whose title or text changed (with the book's new total). */
export const PlanUpdate = Schema.Union([
  Schema.TaggedStruct("Full", { plan: Plan }),
  Schema.TaggedStruct("Chapter", { chapter: PlanChapter, words: Schema.Number }),
]);
export type PlanUpdate = typeof PlanUpdate.Type;

/** What is in the recycle bin, most recently deleted first. A chapter in a deleted volume is listed too. */
export const Trash = Schema.Struct({
  volumes: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, deletedAt: Schema.String })),
  chapters: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, volume: Schema.String, deletedAt: Schema.String })),
  lore: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, category: Schema.String, deletedAt: Schema.String })),
});
export type Trash = typeof Trash.Type;

/** No such volume, chapter or lore entry (or, for a restore, nothing with this id in the recycle bin). */
export class NotInPlan extends Schema.TaggedError<NotInPlan>()("NotInPlan", { id: Schema.String }) {}
/** Only an empty volume can be deleted. */
export class VolumeNotEmpty extends Schema.TaggedError<VolumeNotEmpty>()("VolumeNotEmpty", { id: Schema.String }) {}
