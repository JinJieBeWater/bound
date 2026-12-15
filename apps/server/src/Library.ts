import { NoBookOpen, NotABook, type OpenedBook } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ScopedRef from "effect/ScopedRef";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { Agents } from "./Agents.ts";
import { Backups } from "./Backups.ts";
import * as BookDb from "./BookDb.ts";
import { Drafts } from "./Drafts.ts";
import { Book } from "./BookDb.ts";
import { Events } from "./Events.ts";
import { History } from "./History.ts";
import { Manuscript } from "./Manuscript.ts";
import { Lore } from "./Lore.ts";
import { Plan } from "./Plan.ts";
import { Search } from "./Search.ts";
import { Shelf } from "./Shelf.ts";

/**
 * Everything that works on one open book, built when it opens. Closing it releases them in reverse: texts saved
 * since their last version get one, every watch stream on the book ends, the book is backed up, and the database
 * closes and lets go of the file.
 */
export const BookLayer = (file: string) =>
  Layer.mergeAll(Search.layer, History.layer, Drafts.layer, Agents.layer).pipe(
    Layer.provideMerge(Layer.mergeAll(Plan.layer, Lore.layer)),
    Layer.provideMerge(Manuscript.layer),
    Layer.provideMerge(Events.layer),
    Layer.provideMerge(Backups.layer),
    Layer.provideMerge(BookDb.layer(file)),
  );

export type BookServices = Layer.Success<ReturnType<typeof BookLayer>>;

interface Opened {
  readonly book: OpenedBook;
  readonly context: Context.Context<BookServices>;
}

const make = Effect.gen(function* () {
  const path = yield* Path.Path;
  const shelf = yield* Shelf;
  // Only these: the whole context would carry this layer's own Scope and keep every book open until the app quits.
  const app = Context.pick(FileSystem.FileSystem, Path.Path)(yield* Effect.context<FileSystem.FileSystem | Path.Path>());
  // Holds the open book's services; setting it to none closes the book.
  const opened = yield* ScopedRef.make(() => Option.none<Opened>());

  const current = Effect.flatMap(ScopedRef.get(opened), (book) =>
    Option.isSome(book) ? Effect.succeed(book.value) : Effect.fail(new NoBookOpen()),
  );

  const close = Effect.fn("Library.close")(function* () {
    yield* ScopedRef.set(opened, Effect.succeed(Option.none<Opened>()));
  });

  /**
   * A backup opens as a copy beside its book (`夜行 恢复 <time>.bunsho`): the book's next backups rotate the
   * old ones away, and the writer goes on writing in what they opened.
   */
  const restoreCopy = Effect.fnUntraced(function* (file: string) {
    const backups = path.dirname(file);
    const fs = yield* FileSystem.FileSystem;
    const name = `${path.basename(backups, ".backups")} 恢复 ${path.basename(file, ".bunsho")}`;
    let copy = path.join(path.dirname(backups), `${name}.bunsho`);
    for (let n = 2; yield* fs.exists(copy); n++) copy = path.join(path.dirname(backups), `${name} ${n}.bunsho`);
    yield* fs.copyFile(file, copy);
    return copy;
  });

  const open = Effect.fn("Library.open")(function* (input: string) {
    let file = path.resolve(input);
    if (path.dirname(file).endsWith(".backups") && file.endsWith(".bunsho")) {
      file = yield* restoreCopy(file).pipe(
        Effect.provideContext(app),
        Effect.mapError((e) => new NotABook({ path: file, reason: `复制不出这份备份：${e.message}` })),
      );
    }
    const now = Option.getOrUndefined(yield* ScopedRef.get(opened));
    if (now?.book.path === file) return now.book;
    // The new book opens before the old one closes, so a failed open leaves the old one open.
    yield* ScopedRef.set(
      opened,
      Effect.gen(function* () {
        const context = yield* Layer.build(BookLayer(file)).pipe(Effect.provideContext(app));
        const sql = Context.get(context, SqlClient.SqlClient);
        const rows = yield* sql<{ value: string }>`SELECT value FROM meta WHERE key = 'title'`;
        const book: OpenedBook = { path: file, id: Context.get(context, Book).id, title: rows[0]?.value ?? "" };
        return Option.some({ book, context });
      }),
    );
    const book = (yield* current).book;
    yield* Effect.logInfo(`打开书：${file}`);
    yield* shelf.opened(file, book.title).pipe(Effect.catchCause((cause) => Effect.logWarning("记不下打开的书", cause)));
    return book;
  });

  const create = Effect.fn("Library.create")(function* (input: { path: string; title: string }) {
    const file = path.resolve(input.path);
    yield* BookDb.create(file, input.title).pipe(Effect.provideContext(app));
    return yield* open(file);
  });

  return {
    create,
    open,
    close,
    recent: () => shelf.recent(),
    forget: (path: string) => shelf.forget(path),
    /** Runs `effect` on the open book's services. */
    use: <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | NoBookOpen, Exclude<R, BookServices>> =>
      Effect.flatMap(current, (book) => Effect.provideContext(effect, book.context)),
    /** Runs `stream` on the open book's services; it ends when the book closes. */
    stream: <A, E, R>(stream: Stream.Stream<A, E, R>): Stream.Stream<A, E | NoBookOpen, Exclude<R, BookServices>> =>
      Stream.unwrap(Effect.map(current, (book) => Stream.provideContext(stream, book.context))),
  };
});

/** Creating and opening books, the one book that is open, and the books opened before. */
export class Library extends Context.Service<Library, Effect.Success<typeof make>>()("bunsho/Library") {
  static readonly layer = Layer.effect(Library, make);
}
