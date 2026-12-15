import { FileFailed, NoBookOpen, NotABook, type OpenedBook } from "@bunsho/contracts";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ScopedRef from "effect/ScopedRef";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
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

/** Where new books go unless the writer picks another place: ~/Documents, or BUNSHO_BOOKS_DIR (the tests' folder). */
const BooksDir = Config.String("BUNSHO_BOOKS_DIR").pipe(
  Config.orElse(() => Config.map(Config.String("HOME"), (home) => `${home}/Documents`)),
);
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
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const shelf = yield* Shelf;
  // Only these: the whole context would carry this layer's own Scope and keep every book open until the app quits.
  const app = Context.pick(FileSystem.FileSystem, Path.Path, DateTime.CurrentTimeZone)(
    yield* Effect.context<FileSystem.FileSystem | Path.Path | DateTime.CurrentTimeZone>(),
  );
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
    if (now?.book.path === file) return { ...now.book, title: (yield* Effect.provideContext(Plan.use((plan) => plan.get()), now.context)).title };
    // The new book opens before the old one closes, so a failed open leaves the old one open.
    yield* ScopedRef.set(
      opened,
      Effect.gen(function* () {
        const context = yield* Layer.build(BookLayer(file)).pipe(Effect.provideContext(app));
        const { id, title } = Context.get(context, Book);
        const book: OpenedBook = { path: file, id, title };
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

  /** Renames the open book, in it and on the shelf. */
  const rename = Effect.fn("Library.rename")(function* (input: { title: string }) {
    const book = yield* current;
    yield* Effect.provideContext(Plan.use((plan) => plan.rename(input)), book.context);
    yield* shelf.opened(book.book.path, input.title);
  });

  /** Moves a book's file to the user's Trash (closing it first when it is open) and forgets it. */
  const trash = Effect.fn("Library.trash")(function* (input: string) {
    const file = path.resolve(input);
    if (Option.getOrUndefined(yield* ScopedRef.get(opened))?.book.path === file) yield* close();
    const fail = (e: { message: string }) => new FileFailed({ path: file, detail: e.message });
    const home = yield* Config.String("HOME").pipe(Effect.mapError(fail));
    const bin = path.join(home, ".Trash");
    yield* fs.makeDirectory(bin, { recursive: true }).pipe(Effect.mapError(fail));
    const name = path.basename(file, ".bunsho");
    let target = path.join(bin, `${name}.bunsho`);
    for (let n = 2; yield* Effect.orElseSucceed(fs.exists(target), () => false); n++) target = path.join(bin, `${name} ${n}.bunsho`);
    yield* fs.rename(file, target).pipe(Effect.mapError(fail));
    yield* shelf.forget(file);
  });

  /** `~/Documents/<title>.bunsho` (or under BUNSHO_BOOKS_DIR), or `<title> 2.bunsho` and on while that file exists. */
  const suggestPath = Effect.fn("Library.suggestPath")(function* (input: { title: string }) {
    const fail = (e: { message: string }) => new FileFailed({ path: "~/Documents", detail: e.message });
    const documents = yield* BooksDir.pipe(Effect.mapError(fail));
    const name = input.title.replaceAll("/", "／").trim() || "未命名";
    let file = path.join(documents, `${name}.bunsho`);
    for (let n = 2; yield* Effect.orElseSucceed(fs.exists(file), () => false); n++) file = path.join(documents, `${name} ${n}.bunsho`);
    return file;
  });

  /** The system's open dialog for a `.bunsho` file (through AppleScript: the app's own picker gives no paths). */
  const choose = Effect.fn("Library.choose")(function* () {
    const script = 'POSIX path of (choose file with prompt "打开一本书" of type {"bunsho"})';
    const fail = (e: { message: string }) => new FileFailed({ path: "", detail: e.message });
    const handle = yield* spawner.spawn(ChildProcess.make("osascript", ["-e", script])).pipe(Effect.mapError(fail));
    const out = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString, Effect.mapError(fail));
    // Cancel exits non-zero: no book chosen.
    return (yield* handle.exitCode.pipe(Effect.mapError(fail))) === 0 ? out.trim() : null;
  });

  /** The system's save dialog for a new book, starting at `input`; null when the writer cancels. */
  const chooseLocation = Effect.fn("Library.chooseLocation")(function* (input: string) {
    const quote = (text: string) => `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
    const script = `POSIX path of (choose file name with prompt "存为" default name ${quote(path.basename(input))} default location (POSIX file ${quote(path.dirname(input))}))`;
    const fail = (e: { message: string }) => new FileFailed({ path: input, detail: e.message });
    const handle = yield* spawner.spawn(ChildProcess.make("osascript", ["-e", script])).pipe(Effect.mapError(fail));
    const out = (yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString, Effect.mapError(fail))).trim();
    if ((yield* handle.exitCode.pipe(Effect.mapError(fail))) !== 0) return null;
    return out.endsWith(".bunsho") ? out : `${out}.bunsho`;
  });

  /** Shows a book's file in Finder. */
  const reveal = Effect.fn("Library.reveal")(function* (input: string) {
    const file = path.resolve(input);
    const code = yield* spawner.exitCode(ChildProcess.make("open", ["-R", file])).pipe(Effect.mapError((e) => new FileFailed({ path: file, detail: e.message })));
    if (code !== 0) return yield* new FileFailed({ path: file, detail: "Finder 找不到这个文件" });
  });

  return {
    create,
    open,
    close,
    rename,
    trash,
    reveal,
    suggestPath,
    choose: () => Effect.scoped(choose()),
    chooseLocation: (input: string) => Effect.scoped(chooseLocation(input)),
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
