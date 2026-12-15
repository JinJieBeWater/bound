import type { RecentBook } from "@bunsho/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import { SqliteClient } from "@effect/sql-sqlite-bun";

/** Where the app keeps what is not part of any book: the root database and the server log. */
export const defaultDataDir = () => `${process.env.HOME ?? "."}/Library/Application Support/bunsho`;

/** The root database's tables. No real users yet: change this migration in place. */
const migrations = Migrator.fromRecord({
  "1_app": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE books (path TEXT PRIMARY KEY, title TEXT NOT NULL, opened_at TEXT NOT NULL)`;
  }),
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  yield* Migrator.make({})({ loader: migrations });

  return {
    /** Records that the book at `path` was opened now, under its current title. */
    opened: Effect.fn("Shelf.opened")(function* (path: string, title: string) {
      const at = new Date(yield* Clock.currentTimeMillis).toISOString();
      yield* sql`INSERT INTO books ${sql.insert({ path, title, opened_at: at })}
        ON CONFLICT (path) DO UPDATE SET title = excluded.title, opened_at = excluded.opened_at`;
    }),
    recent: Effect.fn("Shelf.recent")(function* () {
      const rows = yield* sql<{ path: string; title: string; opened_at: string }>`SELECT path, title, opened_at FROM books ORDER BY opened_at DESC`;
      return yield* Effect.forEach(
        rows,
        (row): Effect.Effect<RecentBook> =>
          Effect.map(Effect.orElseSucceed(fs.exists(row.path), () => false), (exists) => ({
            path: row.path,
            title: row.title,
            openedAt: row.opened_at,
            missing: !exists,
          })),
      );
    }),
    forget: Effect.fn("Shelf.forget")(function* (path: string) {
      yield* sql`DELETE FROM books WHERE path = ${path}`;
    }),
  };
});

/** The app's root database `bunsho.sqlite` in the data folder: what belongs to the app, not to one book. */
export class Shelf extends Context.Service<Shelf, Effect.Success<typeof make>>()("bunsho/Shelf") {
  // The root database's client stays inside this layer, so it never meets a book's `SqlClient`.
  static readonly layer = (dataDir: string) =>
    Layer.effect(Shelf, make).pipe(
      Layer.provide(
        Layer.unwrap(
          Effect.gen(function* () {
            yield* (yield* FileSystem.FileSystem).makeDirectory(dataDir, { recursive: true });
            return SqliteClient.layer({ filename: `${dataDir}/bunsho.sqlite` });
          }),
        ),
      ),
    );
}
