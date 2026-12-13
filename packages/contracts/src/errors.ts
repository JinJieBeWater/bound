import * as Schema from "effect/Schema";

/** The folder is not a bunsho book; nothing was written to it. */
export class NotABook extends Schema.TaggedError<NotABook>()("NotABook", {
  dir: Schema.String,
  reason: Schema.String,
}) {}

export class NoBookOpen extends Schema.TaggedError<NoBookOpen>()("NoBookOpen", {}) {}

/** A new book needs an empty or missing folder. */
export class FolderNotEmpty extends Schema.TaggedError<FolderNotEmpty>()("FolderNotEmpty", {
  dir: Schema.String,
}) {}

/** A bug in the server; the server logged it. */
export class ServerFailure extends Schema.TaggedError<ServerFailure>()("ServerFailure", {
  message: Schema.String,
}) {}

/** A git command failed (a lock held by another git, a broken repository). */
export class GitFailed extends Schema.TaggedError<GitFailed>()("GitFailed", {
  command: Schema.String,
  detail: Schema.String,
}) {}

/** Reading or writing a file failed (permissions, a folder where a file should be, a full disk). */
export class DiskFailed extends Schema.TaggedError<DiskFailed>()("DiskFailed", {
  path: Schema.String,
  detail: Schema.String,
}) {}

/** The open book's book.json no longer parses: something outside the app changed it. */
export class InvalidBookJson extends Schema.TaggedError<InvalidBookJson>()("InvalidBookJson", {
  reason: Schema.String,
}) {}
