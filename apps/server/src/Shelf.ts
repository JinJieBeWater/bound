import type { RecentBook } from "@bound/contracts";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Preferences } from "./Preferences.ts";
import * as Rows from "./Rows.ts";

/**
 * Where the app keeps what is not part of any book (the root database, the server log, `server.json`):
 * `BOUND_DATA_DIR`, else the app's folder in the user's Application Support.
 */
export const DataDir = Config.String("BOUND_DATA_DIR").pipe(
  Config.orElse(() =>
    Config.map(Config.String("HOME"), (home) => `${home}/Library/Application Support/bound`),
  ),
);

/** The root database's tables. No real users yet: change this migration in place. */
const migrations = Migrator.fromRecord({
  "1_app": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE books (path TEXT PRIMARY KEY, title TEXT NOT NULL, opened_at TEXT NOT NULL)`;
    // One preference a row, its value JSON: a value that no longer decodes falls back to its default alone.
    yield* sql`CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
  }),
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  yield* Migrator.make({})({ loader: migrations });
  const books = Rows.all(
    Schema.Struct({ path: Schema.String, title: Schema.String, opened_at: Schema.String }),
    () => sql`SELECT path, title, opened_at FROM books ORDER BY opened_at DESC`,
  );

  return {
    /** Records that the book at `path` was opened now, under its current title. */
    opened: Effect.fn("Shelf.opened")(function* (path: string, title: string) {
      const at = DateTime.formatIso(yield* DateTime.now);
      yield* sql`INSERT INTO books ${sql.insert({ path, title, opened_at: at })}
        ON CONFLICT (path) DO UPDATE SET title = excluded.title, opened_at = excluded.opened_at`;
    }),
    recent: Effect.fn("Shelf.recent")(function* () {
      const rows = yield* books;
      return yield* Effect.forEach(rows, (row): Effect.Effect<RecentBook> =>
        Effect.map(
          Effect.orElseSucceed(fs.exists(row.path), () => false),
          (exists) => ({
            path: row.path,
            title: row.title,
            openedAt: row.opened_at,
            missing: !exists,
          }),
        ),
      );
    }),
    forget: Effect.fn("Shelf.forget")(function* (path: string) {
      yield* sql`DELETE FROM books WHERE path = ${path}`;
    }),
  };
});

/** The app's root database `bound.sqlite` in the data folder: what belongs to the app, not to one book. */
export class Shelf extends Context.Service<Shelf, Effect.Success<typeof make>>()("bound/Shelf") {
  // The root database's client stays inside this layer, so it never meets a book's `SqlClient`.
  // Preferences reads only on request, after the migration has run.
  static readonly layer = (dataDir: string) =>
    Layer.mergeAll(Layer.effect(Shelf, make), Preferences.layer).pipe(
      Layer.provide(
        Layer.unwrap(
          Effect.gen(function* () {
            yield* (yield* FileSystem.FileSystem).makeDirectory(dataDir, { recursive: true });
            return SqliteClient.layer({ filename: `${dataDir}/bound.sqlite` });
          }),
        ),
      ),
    );
}
