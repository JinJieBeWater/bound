import { FolderNotEmpty, NoBookOpen, NotABook } from "@bunsho/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ScopedRef from "effect/ScopedRef";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";
import { Book, decodeBookJson } from "./Book.ts";
import * as BookLayout from "./BookLayout.ts";
import { Drafts } from "./Drafts.ts";
import { Events } from "./Events.ts";
import { Git } from "./Git.ts";
import { History } from "./History.ts";
import { Lore } from "./Lore.ts";
import { Manuscript } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";
import { Search } from "./Search.ts";
import { Settings } from "./Settings.ts";
import * as Watcher from "./Watcher.ts";

/**
 * Everything that works on one open book, built when it opens. Closing it releases them in reverse:
 * the watcher stops, pending words are committed, then every watch stream on the book ends.
 */
export const BookLayer = (dir: string) =>
  Layer.mergeAll(Plan.layer, History.layer, Drafts.layer, Search.layer, Lore.layer, Watcher.layer).pipe(
    Layer.provideMerge(Manuscript.layer),
    Layer.provideMerge(Events.layer),
    Layer.provideMerge(Layer.succeed(Book, { dir })),
  );

export type BookServices = Layer.Success<ReturnType<typeof BookLayer>>;

interface OpenedBook {
  readonly dir: string;
  readonly context: Context.Context<BookServices>;
}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git;
  const settings = yield* Settings;
  // Only these: the whole context would carry this layer's own Scope and keep every book open until the app quits.
  const app = Context.pick(Git, FileSystem.FileSystem, Path.Path, ChildProcessSpawner.ChildProcessSpawner)(
    yield* Effect.context<Git | FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner>(),
  );
  // Holds the open book's services; setting it to another book (or none) releases the old one first.
  const opened = yield* ScopedRef.make(() => Option.none<OpenedBook>());

  const current = Effect.flatMap(ScopedRef.get(opened), (book) =>
    Option.isSome(book) ? Effect.succeed(book.value) : Effect.fail(new NoBookOpen()),
  );

  const validate = Effect.fn("Library.validate")(function* (dir: string) {
    const refuse = (reason: string) => Effect.fail(new NotABook({ dir, reason }));
    const raw = yield* fs.readFileString(path.join(dir, BookLayout.BOOK_JSON)).pipe(Effect.option);
    if (Option.isNone(raw)) return yield* refuse("没有 book.json");
    const decoded = yield* Effect.option(decodeBookJson(raw.value));
    if (Option.isNone(decoded)) return yield* refuse("book.json 的格式不对");
    const toplevel = yield* git.run(dir, ["rev-parse", "--show-toplevel"], { okCodes: [128] });
    const real = yield* fs.realPath(dir);
    if (toplevel.code !== 0 || toplevel.stdout.trim() !== real) return yield* refuse("不是 git 仓库的根目录");
  });

  const open = Effect.fn("Library.open")(function* (input: string) {
    const dir = path.resolve(input);
    yield* validate(dir);
    yield* fs.makeDirectory(path.join(dir, BookLayout.APP_DIR), { recursive: true });
    yield* ScopedRef.set(
      opened,
      Layer.build(BookLayer(dir)).pipe(
        Effect.map((context) => Option.some({ dir, context })),
        Effect.provideContext(app),
      ),
    );
    yield* Effect.logInfo(`打开书：${dir}`);
    yield* settings.addRecentBook(dir).pipe(Effect.catchCause((cause) => Effect.logWarning("记不下最近打开的书", cause)));
    return { dir };
  });

  const create = Effect.fn("Library.create")(function* (input: { dir: string; title: string }) {
    const dir = path.resolve(input.dir);
    const existing = yield* fs.readDirectory(dir).pipe(
      Effect.catchIf(
        (e) => e.reason._tag === "NotFound",
        () => Effect.succeed([]),
      ),
    );
    if (existing.length > 0) return yield* new FolderNotEmpty({ dir });
    const files: Array<[string, string]> = [
      [BookLayout.BOOK_JSON, `${JSON.stringify({ title: input.title, volumes: [] }, null, 2)}\n`],
      [BookLayout.SYNOPSIS, ""],
      ["AGENTS.md", BookLayout.agentsMd(input.title)],
      [".gitignore", BookLayout.gitignore],
    ];
    for (const folder of [BookLayout.VOLUMES_DIR, BookLayout.CHAPTERS_DIR, BookLayout.LORE_DIR]) {
      yield* fs.makeDirectory(path.join(dir, folder), { recursive: true });
    }
    for (const [file, content] of files) yield* fs.writeFileString(path.join(dir, file), content);
    yield* git.init(dir);
    yield* git.commit(dir, {
      files: files.map(([file, content]) => ({ path: file, content })),
      author: yield* git.writer(dir),
      message: `新建《${input.title}》`,
    });
    return yield* open(dir);
  });

  return {
    create,
    open,
    close: Effect.fn("Library.close")(function* () {
      yield* ScopedRef.set(opened, Effect.succeed(Option.none<OpenedBook>()));
    }),
    recent: Effect.fn("Library.recent")(function* () {
      return yield* settings.recentBooks();
    }),
    /** Runs `effect` on the open book's services. */
    use: <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | NoBookOpen, Exclude<R, BookServices>> =>
      Effect.flatMap(current, (book) => Effect.provideContext(effect, book.context)),
    /** Runs `stream` on the open book's services; it ends when the book closes. */
    stream: <A, E, R>(stream: Stream.Stream<A, E, R>): Stream.Stream<A, E | NoBookOpen, Exclude<R, BookServices>> =>
      Stream.unwrap(Effect.map(current, (book) => Stream.provideContext(stream, book.context))),
  };
});

/** Creating and opening books, the one book that is open, and the list of recent ones. */
export class Library extends Context.Service<Library, Effect.Success<typeof make>>()("bunsho/Library") {
  static readonly layer = Layer.effect(Library, make);
}
