import * as Schema from "effect/Schema";

/** The file is not a bound book (missing, not SQLite, or without a book's tables); nothing was written to it. */
export class NotABook extends Schema.TaggedError<NotABook>()("NotABook", {
  path: Schema.String,
  reason: Schema.String,
}) {}

/** Another bound server has this book open. */
export class BookInUse extends Schema.TaggedError<BookInUse>()("BookInUse", {
  path: Schema.String,
}) {}

/** A new book needs a path where no file exists yet. */
export class BookExists extends Schema.TaggedError<BookExists>()("BookExists", {
  path: Schema.String,
}) {}

export class NoBookOpen extends Schema.TaggedError<NoBookOpen>()("NoBookOpen", {}) {}

/** A bug in the server; the server logged it. */
export class ServerFailure extends Schema.TaggedError<ServerFailure>()("ServerFailure", {
  message: Schema.String,
}) {}

/** The book's database failed (a full disk, a corrupt file). */
export class DatabaseFailed extends Schema.TaggedError<DatabaseFailed>()("DatabaseFailed", {
  detail: Schema.String,
}) {}

/** Moving or showing a book's file failed (it is gone, or the folder refuses). */
export class FileFailed extends Schema.TaggedError<FileFailed>()("FileFailed", {
  path: Schema.String,
  detail: Schema.String,
}) {}
