import { BookExists, BookInUse, FileFailed, NotABook } from "@bound/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Reactivity from "effect/reactivity/Reactivity";
import * as Schema from "effect/Schema";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import * as Rows from "./Rows.ts";

/** The open book: its file, and the id and title stored inside it. Every service built for one book reads it from here. */
export class Book extends Context.Service<
  Book,
  { readonly file: string; readonly id: string; readonly title: string }
>()("bound/Book") {}

/** The book's tables. No real users yet: change this migration in place instead of adding another. */
const migrations = Migrator.fromRecord({
  "1_book": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
    // A deleted volume or chapter keeps its position, so restoring it puts it back where it was.
    yield* sql`CREATE TABLE volumes (id TEXT PRIMARY KEY, position INTEGER NOT NULL, deleted_at TEXT)`;
    yield* sql`CREATE TABLE chapters (
      id TEXT PRIMARY KEY,
      volume TEXT NOT NULL,
      position INTEGER NOT NULL,
      extra INTEGER NOT NULL DEFAULT 0,
      words INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT
    )`;
    yield* sql`CREATE INDEX chapters_by_volume ON chapters (volume, position)`;
    yield* sql`CREATE TABLE lore (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL DEFAULT '',
      aliases TEXT NOT NULL DEFAULT '[]',
      deleted_at TEXT
    )`;
    yield* sql`CREATE TABLE texts (doc TEXT NOT NULL, part TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (doc, part))`;
    // A version holds every text of one document (gzipped JSON); `started_at` (ms) opens its ten-minute window, `at` is its last save.
    yield* sql`CREATE TABLE versions (
      id INTEGER PRIMARY KEY,
      doc TEXT NOT NULL,
      author TEXT,
      started_at INTEGER NOT NULL,
      at TEXT NOT NULL,
      words INTEGER NOT NULL,
      delta INTEGER NOT NULL,
      body BLOB NOT NULL
    )`;
    yield* sql`CREATE INDEX versions_by_doc ON versions (doc, id)`;
    yield* sql`CREATE TABLE drafts (
      id TEXT PRIMARY KEY,
      agent TEXT NOT NULL,
      task TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL,
      submitted_at TEXT,
      closed_at TEXT
    )`;
    yield* sql`CREATE TABLE draft_items (
      id INTEGER PRIMARY KEY,
      draft TEXT NOT NULL,
      kind TEXT NOT NULL,
      doc TEXT,
      part TEXT,
      base TEXT,
      proposed TEXT,
      payload TEXT
    )`;
    yield* sql`CREATE UNIQUE INDEX draft_edits ON draft_items (draft, doc, part) WHERE kind = 'edit'`;
    yield* sql`CREATE TABLE draft_decisions (
      draft TEXT NOT NULL,
      change TEXT NOT NULL,
      state TEXT NOT NULL,
      created TEXT,
      PRIMARY KEY (draft, change)
    )`;
  }),
});

const migrate = Migrator.make({})({ loader: migrations });

/**
 * The file as a SQLite client. No `-wal` file beside it, so the one file is the whole book whenever no write is
 * running; `locking_mode=EXCLUSIVE` keeps the write lock taken at open until the client closes, so a second
 * server opening the same book fails at once instead of overwriting it.
 */
const connect = (file: string, options: { create: boolean }) =>
  Effect.gen(function* () {
    const client = yield* SqliteClient.make({
      filename: file,
      create: options.create,
      disableWAL: true,
      busyTimeout: 0,
    }).pipe(Effect.provide(Reactivity.layer));
    const lock = Effect.gen(function* () {
      yield* client`PRAGMA locking_mode = EXCLUSIVE`;
      yield* client`BEGIN EXCLUSIVE`;
      yield* client`COMMIT`;
    });
    yield* lock.pipe(
      Effect.mapError((error: SqlError) =>
        error.reason._tag === "LockTimeoutError"
          ? new BookInUse({ path: file })
          : new NotABook({ path: file, reason: error.message }),
      ),
    );
    return client;
  });

const exists = (fs: FileSystem.FileSystem, file: string) =>
  Effect.orElseSucceed(fs.exists(file), () => false);

/**
 * Reads the file's first bytes off the server's thread: macOS holds a first read in 文稿 while it asks the writer,
 * and SQLite's open would hold the whole server (and its connection to the app) that long.
 */
const readable = (fs: FileSystem.FileSystem, file: string) =>
  Effect.scoped(Effect.flatMap(fs.open(file), (handle) => handle.readAlloc(16))).pipe(
    Effect.mapError((e) =>
      e.reason._tag === "NotFound"
        ? new NotABook({ path: file, reason: "文件不存在" })
        : new FileFailed({ path: file, detail: e.message }),
    ),
  );

/** No `-wal` beside the book: set only once the file is known to be a book, since it rewrites the file's header. */
const oneFile = (client: SqlClient.SqlClient) => client`PRAGMA journal_mode = DELETE`;

const isBook = (client: SqlClient.SqlClient) =>
  Effect.map(
    Rows.all(
      Schema.Struct({ n: Schema.Number }),
      () => client`SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'meta'`,
    ),
    (rows) => rows[0]?.n === 1,
  );

const readMeta = (client: SqlClient.SqlClient) =>
  Effect.map(
    Rows.all(
      Schema.Struct({ key: Schema.String, value: Schema.String }),
      () => client`SELECT key, value FROM meta`,
    ),
    (rows) => new Map(rows.map((r) => [r.key, r.value])),
  );

/** Creates the book file with its tables, id, title, first volume and first chapter; `file` must not exist. */
export const create = Effect.fn("BookDb.create")(function* (file: string, title: string) {
  const fs = yield* FileSystem.FileSystem;
  if (yield* exists(fs, file)) return yield* new BookExists({ path: file });
  yield* Effect.scoped(
    Effect.gen(function* () {
      const client = yield* connect(file, { create: true });
      yield* oneFile(client);
      yield* migrate.pipe(Effect.provideService(SqlClient.SqlClient, client));
      yield* client`INSERT INTO meta ${client.insert([
        { key: "id", value: crypto.randomUUID() },
        { key: "title", value: title },
      ])}`;
      // Most web serials start without volumes: one untitled volume holds the chapters until the writer adds another.
      const volume = crypto.randomUUID();
      yield* client`INSERT INTO volumes ${client.insert({ id: volume, position: 0 })}`;
      // …and its first chapter, so a new book opens straight into writing.
      yield* client`INSERT INTO chapters ${client.insert({ id: crypto.randomUUID(), volume, position: 0 })}`;
    }),
  );
});

/** The open book's database (`SqlClient`) and `Book`; the client closes, releasing the lock, when the layer does. */
export const layer = (file: string) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* readable(fs, file);
      const client = yield* connect(file, { create: false });
      if (!(yield* isBook(client)))
        return yield* new NotABook({ path: file, reason: "文件格式不受支持" });
      yield* oneFile(client);
      yield* migrate.pipe(Effect.provideService(SqlClient.SqlClient, client));
      const meta = yield* readMeta(client);
      const id = meta.get("id");
      if (id === undefined) return yield* new NotABook({ path: file, reason: "书里没有 id" });
      return Context.make(SqlClient.SqlClient, client as SqlClient.SqlClient).pipe(
        Context.add(Book, { file, id, title: meta.get("title") ?? "" }),
      );
    }),
  );
