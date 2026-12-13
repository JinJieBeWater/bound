import * as Schema from "effect/Schema";

/** What changed in the open book, pushed to clients. */
export const BookEvent = Schema.Union([
  /** A file changed on disk outside the app (another editor, an agent in the main folder); its text was committed as `外部改动`. */
  Schema.TaggedStruct("DocumentChanged", { path: Schema.String }),
  /** book.json or the set of chapter files changed. */
  Schema.TaggedStruct("PlanChanged", {}),
  /** A `draft/*` branch appeared, moved or went away. */
  Schema.TaggedStruct("DraftsChanged", {}),
  /** The server committed these files (history views refresh). */
  Schema.TaggedStruct("Committed", { sha: Schema.String, author: Schema.String, paths: Schema.Array(Schema.String) }),
]);
export type BookEvent = typeof BookEvent.Type;
