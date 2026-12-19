import * as Schema from "effect/Schema";

export const OpenedBook = Schema.Struct({
  path: Schema.String,
  id: Schema.String,
  title: Schema.String,
});
export type OpenedBook = typeof OpenedBook.Type;

/** A book opened before; `missing` when its file is no longer at `path`. */
export const RecentBook = Schema.Struct({
  path: Schema.String,
  title: Schema.String,
  openedAt: Schema.String,
  missing: Schema.Boolean,
});
export type RecentBook = typeof RecentBook.Type;
