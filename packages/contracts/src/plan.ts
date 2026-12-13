import * as Schema from "effect/Schema";

export const PlanChapter = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  outline: Schema.String,
  words: Schema.Number,
  /** Listed in book.json but its file is gone. */
  missing: Schema.Boolean,
});
export type PlanChapter = typeof PlanChapter.Type;

export const PlanVolume = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  outline: Schema.String,
  chapters: Schema.Array(PlanChapter),
});
export type PlanVolume = typeof PlanVolume.Type;

/** The planning view's data: master outline, volumes with their outlines, chapters with outlines and word counts. */
export const Plan = Schema.Struct({
  title: Schema.String,
  master: Schema.Struct({ path: Schema.String, text: Schema.String }),
  volumes: Schema.Array(PlanVolume),
  /** Chapter files that book.json does not list (written by another tool). */
  unlisted: Schema.Array(Schema.String),
  /** Chapters deleted earlier and not back on disk; restore one from its history, then move it into a volume. */
  deleted: Schema.Array(Schema.String),
  words: Schema.Number,
});
export type Plan = typeof Plan.Type;

export class NameTaken extends Schema.TaggedError<NameTaken>()("NameTaken", { name: Schema.String }) {}
export class InvalidName extends Schema.TaggedError<InvalidName>()("InvalidName", { title: Schema.String }) {}
export class NotInPlan extends Schema.TaggedError<NotInPlan>()("NotInPlan", { name: Schema.String }) {}
export class VolumeNotEmpty extends Schema.TaggedError<VolumeNotEmpty>()("VolumeNotEmpty", { name: Schema.String }) {}
