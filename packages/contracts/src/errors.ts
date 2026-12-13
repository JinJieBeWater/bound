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

/** Something failed that the writer cannot fix from the app (git, the disk); the message says what. */
export class ServerFailure extends Schema.TaggedError<ServerFailure>()("ServerFailure", {
  message: Schema.String,
}) {}
